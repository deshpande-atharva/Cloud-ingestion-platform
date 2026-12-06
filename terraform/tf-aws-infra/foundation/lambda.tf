###############################################################################
# Lambda Functions — s3-normalizer, dlq-notifier
###############################################################################

# ============================= S3 Normalizer Lambda ==========================

resource "aws_iam_role" "s3_normalizer" {
  name = "${var.environment}-s3-normalizer-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
      }
    ]
  })

  tags = { Name = "${var.environment}-s3-normalizer-role" }
}

resource "aws_iam_role_policy" "s3_normalizer" {
  name = "${var.environment}-s3-normalizer-policy"
  role = aws_iam_role.s3_normalizer.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "S3Read"
        Effect   = "Allow"
        Action   = ["s3:GetObject", "s3:HeadObject"]
        Resource = "${aws_s3_bucket.raw.arn}/*"
      },
      {
        Sid      = "KMSDecryptS3"
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.s3.arn
      },
      {
        Sid      = "SQSSendReconcile"
        Effect   = "Allow"
        Action   = ["sqs:SendMessage"]
        Resource = aws_sqs_queue.stage["reconcile"].arn
      },
      {
        Sid      = "KMSEncryptSQS"
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.secrets.arn
      },
      {
        Sid    = "CloudWatchLogs"
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents"
        ]
        Resource = "arn:aws:logs:${var.aws_region}:${local.account_id}:*"
      },
      {
        Sid      = "XRayTracing"
        Effect   = "Allow"
        Action   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
        Resource = "*"
      }
    ]
  })
}

resource "aws_lambda_function" "s3_normalizer" {
  function_name = "${var.environment}-s3-normalizer"
  role          = aws_iam_role.s3_normalizer.arn
  handler       = "index.handler"
  runtime       = "nodejs20.x"
  timeout       = 30
  memory_size   = 256

  reserved_concurrent_executions = 10

  s3_bucket = aws_s3_bucket.processed.id
  s3_key    = "lambda-packages/event-glue.zip"

  dead_letter_config {
    target_arn = aws_sqs_queue.dlq["reconcile"].arn
  }

  tracing_config {
    mode = "Active"
  }

  environment {
    variables = {
      RECONCILE_QUEUE_URL = aws_sqs_queue.stage["reconcile"].id
      ENVIRONMENT         = var.environment
    }
  }

  tags = { Name = "${var.environment}-s3-normalizer" }
}

resource "aws_lambda_alias" "s3_normalizer_live" {
  name             = "live"
  function_name    = aws_lambda_function.s3_normalizer.function_name
  function_version = aws_lambda_function.s3_normalizer.version
}

resource "aws_cloudwatch_log_group" "s3_normalizer" {
  name              = "/aws/lambda/${aws_lambda_function.s3_normalizer.function_name}"
  retention_in_days = 14

  tags = { Name = "${var.environment}-s3-normalizer-logs" }
}

# ============================= DLQ Notifier Lambda ===========================

resource "aws_iam_role" "dlq_notifier" {
  name = "${var.environment}-dlq-notifier-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { Service = "lambda.amazonaws.com" }
        Action    = "sts:AssumeRole"
      }
    ]
  })

  tags = { Name = "${var.environment}-dlq-notifier-role" }
}

resource "aws_iam_role_policy" "dlq_notifier" {
  name = "${var.environment}-dlq-notifier-policy"
  role = aws_iam_role.dlq_notifier.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "SQSRead"
        Effect = "Allow"
        Action = [
          "sqs:ReceiveMessage",
          "sqs:DeleteMessage",
          "sqs:GetQueueAttributes"
        ]
        Resource = [for q in aws_sqs_queue.dlq : q.arn]
      },
      {
        Sid      = "SNSPublish"
        Effect   = "Allow"
        Action   = ["sns:Publish"]
        Resource = aws_sns_topic.dlq_alarms.arn
      },
      {
        Sid      = "KMSAccess"
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:GenerateDataKey"]
        Resource = aws_kms_key.secrets.arn
      },
      {
        Sid    = "CloudWatchLogs"
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents"
        ]
        Resource = "arn:aws:logs:${var.aws_region}:${local.account_id}:*"
      },
      {
        Sid      = "XRayTracing"
        Effect   = "Allow"
        Action   = ["xray:PutTraceSegments", "xray:PutTelemetryRecords"]
        Resource = "*"
      }
    ]
  })
}

resource "aws_lambda_function" "dlq_notifier" {
  function_name = "${var.environment}-dlq-notifier"
  role          = aws_iam_role.dlq_notifier.arn
  handler       = "index.handler"
  runtime       = "nodejs20.x"
  timeout       = 30
  memory_size   = 128

  reserved_concurrent_executions = 5

  s3_bucket = aws_s3_bucket.processed.id
  s3_key    = "lambda-packages/event-glue.zip"

  dead_letter_config {
    target_arn = aws_sqs_queue.dlq["reconcile"].arn
  }

  tracing_config {
    mode = "Active"
  }

  environment {
    variables = {
      ALARM_TOPIC_ARN = aws_sns_topic.dlq_alarms.arn
      ENVIRONMENT     = var.environment
    }
  }

  tags = { Name = "${var.environment}-dlq-notifier" }
}

resource "aws_lambda_alias" "dlq_notifier_live" {
  name             = "live"
  function_name    = aws_lambda_function.dlq_notifier.function_name
  function_version = aws_lambda_function.dlq_notifier.version
}

resource "aws_cloudwatch_log_group" "dlq_notifier" {
  name              = "/aws/lambda/${aws_lambda_function.dlq_notifier.function_name}"
  retention_in_days = 14

  tags = { Name = "${var.environment}-dlq-notifier-logs" }
}

# --- Event source mappings for DLQ notifier (one per DLQ) -------------------

resource "aws_lambda_event_source_mapping" "dlq_notifier" {
  for_each = toset(local.queue_stages)

  event_source_arn = aws_sqs_queue.dlq[each.key].arn
  function_name    = aws_lambda_alias.dlq_notifier_live.arn
  batch_size       = 10
  enabled          = true
}
