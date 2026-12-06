###############################################################################
# AWS Fault Injection Service (FIS) — Chaos Engineering Experiments
###############################################################################

# ============================= IAM Role for FIS ==============================

resource "aws_iam_role" "fis" {
  name = "${var.environment}-fis-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "fis.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

resource "aws_iam_role_policy" "fis" {
  name = "${var.environment}-fis-policy"
  role = aws_iam_role.fis.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "EC2Actions"
        Effect = "Allow"
        Action = [
          "ec2:DescribeInstances",
          "ec2:StopInstances",
          "ec2:StartInstances",
          "ec2:TerminateInstances",
          "ec2:RebootInstances",
          "ec2:SendSpotInstanceInterruptions"
        ]
        Resource = "*"
        Condition = {
          StringEquals = {
            "aws:ResourceTag/Environment" = var.environment
          }
        }
      },
      {
        Sid    = "EC2DescribeNoCondition"
        Effect = "Allow"
        Action = [
          "ec2:DescribeInstances",
          "ec2:DescribeAvailabilityZones"
        ]
        Resource = "*"
      },
      {
        Sid    = "CloudWatchForStopConditions"
        Effect = "Allow"
        Action = [
          "cloudwatch:DescribeAlarms"
        ]
        Resource = "*"
      },
      {
        Sid    = "FISLogging"
        Effect = "Allow"
        Action = [
          "logs:CreateLogDelivery",
          "logs:PutLogEvents",
          "logs:CreateLogStream"
        ]
        Resource = "*"
      },
      {
        Sid    = "SSMForAZImpairment"
        Effect = "Allow"
        Action = [
          "ssm:SendCommand",
          "ssm:ListCommands",
          "ssm:ListCommandInvocations",
          "ssm:GetParameter"
        ]
        Resource = "*"
      },
      {
        Sid    = "NetworkActions"
        Effect = "Allow"
        Action = [
          "ec2:CreateNetworkAcl",
          "ec2:CreateNetworkAclEntry",
          "ec2:DeleteNetworkAcl",
          "ec2:DeleteNetworkAclEntry",
          "ec2:DescribeNetworkAcls",
          "ec2:DescribeSubnets",
          "ec2:DescribeVpcs",
          "ec2:ReplaceNetworkAclAssociation"
        ]
        Resource = "*"
      }
    ]
  })
}

# ============================= Stop Condition Alarm ==========================

resource "aws_cloudwatch_metric_alarm" "fis_stop_condition" {
  alarm_name          = "${var.environment}-fis-high-error-rate"
  comparison_operator = "GreaterThanOrEqualToThreshold"
  evaluation_periods  = 2
  metric_name         = "5XXError"
  namespace           = "AWS/ApplicationELB"
  period              = 60
  statistic           = "Sum"
  threshold           = 50
  alarm_description   = "Stop FIS experiments when 5xx error rate is too high"
  treat_missing_data  = "notBreaching"

  dimensions = {
    LoadBalancer = "${var.environment}-alb"
  }

  tags = {
    Environment = var.environment
    ManagedBy   = "terraform"
  }
}

# ============================= Experiment: Spot Interruption =================

resource "aws_fis_experiment_template" "spot_interruption" {
  description = "Simulate spot instance interruption for 2 instances"
  role_arn    = aws_iam_role.fis.arn

  stop_condition {
    source = "aws:cloudwatch:alarm"
    value  = aws_cloudwatch_metric_alarm.fis_stop_condition.arn
  }

  action {
    name        = "spot-interruption"
    action_id   = "aws:ec2:send-spot-instance-interruptions"
    description = "Send spot interruption notice to 2 instances"

    parameter {
      key   = "durationBeforeInterruption"
      value = "PT2M"
    }

    target {
      key   = "SpotInstances"
      value = "spot-targets"
    }
  }

  target {
    name           = "spot-targets"
    resource_type  = "aws:ec2:spot-instance"
    selection_mode = "COUNT(2)"

    resource_tag {
      key   = "Environment"
      value = var.environment
    }
  }

  tags = {
    Environment = var.environment
    Experiment  = "spot-interruption"
    ManagedBy   = "terraform"
  }
}

# ============================= Experiment: Instance Termination ==============

resource "aws_fis_experiment_template" "instance_termination" {
  description = "Terminate 1 instance to test self-healing"
  role_arn    = aws_iam_role.fis.arn

  stop_condition {
    source = "aws:cloudwatch:alarm"
    value  = aws_cloudwatch_metric_alarm.fis_stop_condition.arn
  }

  action {
    name        = "terminate-instance"
    action_id   = "aws:ec2:terminate-instances"
    description = "Terminate 1 instance by tag"

    target {
      key   = "Instances"
      value = "ec2-targets"
    }
  }

  target {
    name           = "ec2-targets"
    resource_type  = "aws:ec2:instance"
    selection_mode = "COUNT(1)"

    resource_tag {
      key   = "Environment"
      value = var.environment
    }
  }

  tags = {
    Environment = var.environment
    Experiment  = "instance-termination"
    ManagedBy   = "terraform"
  }
}

# ============================= Experiment: AZ Availability ===================

resource "aws_fis_experiment_template" "az_availability" {
  description = "Simulate AZ impairment by disrupting network connectivity"
  role_arn    = aws_iam_role.fis.arn

  stop_condition {
    source = "aws:cloudwatch:alarm"
    value  = aws_cloudwatch_metric_alarm.fis_stop_condition.arn
  }

  action {
    name        = "az-disruption"
    action_id   = "aws:network:disrupt-connectivity"
    description = "Disrupt connectivity to simulate AZ failure"

    parameter {
      key   = "duration"
      value = "PT5M"
    }

    parameter {
      key   = "scope"
      value = "all"
    }

    target {
      key   = "Subnets"
      value = "subnet-targets"
    }
  }

  target {
    name           = "subnet-targets"
    resource_type  = "aws:ec2:subnet"
    selection_mode = "COUNT(1)"

    resource_tag {
      key   = "Environment"
      value = var.environment
    }
  }

  tags = {
    Environment = var.environment
    Experiment  = "az-availability"
    ManagedBy   = "terraform"
  }
}
