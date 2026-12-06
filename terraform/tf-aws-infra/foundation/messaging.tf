###############################################################################
# Messaging Infrastructure — SNS, SQS, EventBridge, CloudWatch Alarms
###############################################################################

# ============================= SNS Topic =====================================

resource "aws_sns_topic" "job_events" {
  name              = "${var.environment}-job-events"
  kms_master_key_id = aws_kms_key.secrets.arn

  tags = { Name = "${var.environment}-job-events" }
}

# ============================= SQS Queues ====================================

locals {
  queue_stages = ["validate", "scan", "extract", "thumbnail", "redact", "finalize", "reconcile"]
}

# --- Dead-letter queues ------------------------------------------------------

resource "aws_sqs_queue" "dlq" {
  for_each = toset(local.queue_stages)

  name                      = "${var.environment}-q-${each.key}-dlq"
  message_retention_seconds = 1209600 # 14 days
  kms_master_key_id         = aws_kms_key.secrets.arn

  tags = { Name = "${var.environment}-q-${each.key}-dlq" }
}

# --- Main queues -------------------------------------------------------------

resource "aws_sqs_queue" "stage" {
  for_each = toset(local.queue_stages)

  name                       = "${var.environment}-q-${each.key}"
  receive_wait_time_seconds  = 20
  visibility_timeout_seconds = 300
  kms_master_key_id          = aws_kms_key.secrets.arn

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.dlq[each.key].arn
    maxReceiveCount     = 5
  })

  tags = { Name = "${var.environment}-q-${each.key}" }
}

# --- SQS policies allowing SNS to send messages -----------------------------

resource "aws_sqs_queue_policy" "allow_sns" {
  for_each = toset(local.queue_stages)

  queue_url = aws_sqs_queue.stage[each.key].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowSNSPublish"
        Effect    = "Allow"
        Principal = { Service = "sns.amazonaws.com" }
        Action    = "sqs:SendMessage"
        Resource  = aws_sqs_queue.stage[each.key].arn
        Condition = {
          ArnEquals = {
            "aws:SourceArn" = aws_sns_topic.job_events.arn
          }
        }
      }
    ]
  })
}

# ============================= SNS → SQS Subscriptions =======================

resource "aws_sns_topic_subscription" "validate" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["validate"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["job.created"]
  })
}

resource "aws_sns_topic_subscription" "scan" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["scan"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["stage.completed"]
    stage      = ["validate"]
  })
}

resource "aws_sns_topic_subscription" "extract" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["extract"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["stage.completed"]
    stage      = ["scan"]
  })
}

resource "aws_sns_topic_subscription" "thumbnail" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["thumbnail"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["stage.completed"]
    stage      = ["extract"]
  })
}

resource "aws_sns_topic_subscription" "redact" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["redact"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["stage.completed"]
    stage      = ["extract"]
  })
}

resource "aws_sns_topic_subscription" "finalize" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["finalize"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["stage.completed"]
    stage      = ["thumbnail", "redact"]
  })
}

resource "aws_sns_topic_subscription" "reconcile" {
  topic_arn            = aws_sns_topic.job_events.arn
  protocol             = "sqs"
  endpoint             = aws_sqs_queue.stage["reconcile"].arn
  raw_message_delivery = true

  filter_policy = jsonencode({
    event_type = ["job.created", "upload.completed"]
  })
}

# ============================= S3 → EventBridge ==============================

resource "aws_s3_bucket_notification" "raw_eventbridge" {
  bucket      = aws_s3_bucket.raw.id
  eventbridge = true
}

# --- EventBridge rule: S3 ObjectCreated on raw bucket, prefix tenants/ -------

resource "aws_cloudwatch_event_rule" "s3_object_created" {
  name        = "${var.environment}-s3-object-created"
  description = "Fires when objects are created under tenants/ in the raw bucket"

  event_pattern = jsonencode({
    source      = ["aws.s3"]
    detail-type = ["Object Created"]
    detail = {
      bucket = {
        name = [aws_s3_bucket.raw.id]
      }
      object = {
        key = [{ prefix = "tenants/" }]
      }
    }
  })

  tags = { Name = "${var.environment}-s3-object-created" }
}

resource "aws_cloudwatch_event_target" "s3_normalizer_lambda" {
  rule      = aws_cloudwatch_event_rule.s3_object_created.name
  target_id = "s3-normalizer"
  arn       = aws_lambda_alias.s3_normalizer_live.arn
}

resource "aws_lambda_permission" "allow_eventbridge_s3_normalizer" {
  statement_id  = "AllowEventBridgeInvoke"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.s3_normalizer.function_name
  qualifier     = aws_lambda_alias.s3_normalizer_live.name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.s3_object_created.arn
}

# ============================= CloudWatch DLQ Alarms =========================

resource "aws_sns_topic" "dlq_alarms" {
  name              = "${var.environment}-dlq-alarms"
  kms_master_key_id = aws_kms_key.secrets.arn

  tags = { Name = "${var.environment}-dlq-alarms" }
}

resource "aws_cloudwatch_metric_alarm" "dlq_not_empty" {
  for_each = toset(local.queue_stages)

  alarm_name          = "${var.environment}-${each.key}-dlq-not-empty"
  alarm_description   = "Messages visible in ${each.key} DLQ"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "ApproximateNumberOfMessagesVisible"
  namespace           = "AWS/SQS"
  period              = 60
  statistic           = "Maximum"
  threshold           = 0
  treat_missing_data  = "notBreaching"

  dimensions = {
    QueueName = aws_sqs_queue.dlq[each.key].name
  }

  alarm_actions = [aws_sns_topic.dlq_alarms.arn]
  ok_actions    = [aws_sns_topic.dlq_alarms.arn]

  tags = { Name = "${var.environment}-${each.key}-dlq-alarm" }
}
