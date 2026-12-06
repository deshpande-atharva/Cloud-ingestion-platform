###############################################################################
# Session Stack — ALB, ASG, Launch Template, RDS, Security Groups, DNS
###############################################################################

# ============================= Security Groups ==============================

resource "aws_security_group" "lb" {
  name        = "${var.environment}-lb-sg"
  description = "Allow inbound HTTP/HTTPS to the load balancer"
  vpc_id      = local.vpc_id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-lb-sg" }
}

resource "aws_security_group" "app" {
  name        = "${var.environment}-app-sg"
  description = "Allow traffic from the LB to application instances"
  vpc_id      = local.vpc_id

  ingress {
    description     = "SSH from LB SG"
    from_port       = 22
    to_port         = 22
    protocol        = "tcp"
    security_groups = [aws_security_group.lb.id]
  }

  ingress {
    description     = "Application port"
    from_port       = var.application_port
    to_port         = var.application_port
    protocol        = "tcp"
    security_groups = [aws_security_group.lb.id]
  }

  ingress {
    description     = "HTTP from LB"
    from_port       = 80
    to_port         = 80
    protocol        = "tcp"
    security_groups = [aws_security_group.lb.id]
  }

  ingress {
    description     = "HTTPS from LB"
    from_port       = 443
    to_port         = 443
    protocol        = "tcp"
    security_groups = [aws_security_group.lb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-app-sg" }
}

resource "aws_security_group" "rds" {
  name        = "${var.environment}-rds-sg"
  description = "Allow MySQL from application instances only"
  vpc_id      = local.vpc_id

  ingress {
    description     = "MySQL from app SG"
    from_port       = 3306
    to_port         = 3306
    protocol        = "tcp"
    security_groups = [aws_security_group.app.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = { Name = "${var.environment}-rds-sg" }
}

# ============================= IAM for EC2 ==================================

resource "aws_iam_role" "ec2" {
  name = "${var.environment}-webserver-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ec2.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })

  tags = { Name = "${var.environment}-webserver-ec2-role" }
}

resource "aws_iam_policy" "ec2" {
  name        = "${var.environment}-ec2-policy"
  description = "S3, RDS, KMS, CloudWatch, Secrets Manager, SSM access for EC2"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = ["s3:ListBucket", "s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
        Resource = [
          "arn:aws:s3:::${local.raw_bucket_name}",
          "arn:aws:s3:::${local.raw_bucket_name}/*"
        ]
      },
      {
        Effect   = "Allow"
        Action   = ["rds:DescribeDBInstances", "rds:Connect"]
        Resource = "*"
      },
      {
        Effect = "Allow"
        Action = [
          "kms:Encrypt", "kms:Decrypt", "kms:ReEncrypt*",
          "kms:GenerateDataKey*", "kms:DescribeKey",
          "kms:GenerateDataKeyWithoutPlaintext", "kms:CreateGrant"
        ]
        Resource = [
          local.kms_ebs_arn, local.kms_rds_arn,
          local.kms_s3_arn, local.kms_secrets_arn
        ]
      },
      {
        Effect = "Allow"
        Action = [
          "logs:CreateLogGroup", "logs:CreateLogStream",
          "logs:PutLogEvents", "logs:DescribeLogStreams",
          "cloudwatch:PutMetricData"
        ]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["ssm:GetParameter", "ssm:GetParameters"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["iam:PassRole"]
        Resource = [aws_iam_role.ec2.arn]
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "ec2" {
  role       = aws_iam_role.ec2.name
  policy_arn = aws_iam_policy.ec2.arn
}

resource "aws_iam_instance_profile" "ec2" {
  name = "${var.environment}-webserver-instance-profile"
  role = aws_iam_role.ec2.name
}

# ============================= RDS ==========================================

resource "random_password" "db" {
  length           = 16
  special          = true
  override_special = "!^*()-_[]{}|,<>?"
}

resource "aws_secretsmanager_secret" "db_password" {
  name                    = "${var.environment}-db-password"
  kms_key_id              = local.kms_secrets_arn
  description             = "RDS master password for ${var.environment}"
  recovery_window_in_days = 0

  tags = { Name = "${var.environment}-db-password" }
}

resource "aws_secretsmanager_secret_version" "db_password" {
  secret_id     = aws_secretsmanager_secret.db_password.id
  secret_string = jsonencode({ password = random_password.db.result })
}

data "aws_secretsmanager_secret_version" "db_password" {
  secret_id  = aws_secretsmanager_secret.db_password.id
  depends_on = [aws_secretsmanager_secret_version.db_password]
}

locals {
  db_password = jsondecode(data.aws_secretsmanager_secret_version.db_password.secret_string)["password"]
}

resource "aws_db_subnet_group" "private" {
  name       = "${var.environment}-db-subnet-group"
  subnet_ids = local.private_subnet_ids

  tags = { Name = "${var.environment}-db-subnet-group" }
}

resource "aws_db_parameter_group" "mysql" {
  name        = "${var.environment}-mysql80-params"
  family      = "mysql8.0"
  description = "Custom parameter group for MySQL 8.0"

  tags = { Name = "${var.environment}-mysql80-params" }
}

resource "aws_db_instance" "mysql" {
  identifier             = "${var.environment}-csye6225"
  engine                 = "mysql"
  engine_version         = "8.0"
  instance_class         = "db.t3.micro"
  allocated_storage      = 20
  db_name                = var.db_snapshot_id == "" ? var.db_name : null
  username               = var.db_username
  password               = local.db_password
  snapshot_identifier    = var.db_snapshot_id != "" ? var.db_snapshot_id : null
  db_subnet_group_name   = aws_db_subnet_group.private.name
  vpc_security_group_ids = [aws_security_group.rds.id]
  parameter_group_name   = aws_db_parameter_group.mysql.name
  multi_az               = false
  publicly_accessible    = false
  skip_final_snapshot    = true
  storage_encrypted      = true
  kms_key_id             = local.kms_rds_arn

  tags = { Name = "${var.environment}-csye6225-rds" }
}

# ============================= ALB ==========================================

resource "aws_lb" "web" {
  name                       = "${var.environment}-web-alb"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.lb.id]
  subnets                    = local.public_subnet_ids
  enable_deletion_protection = false

  enable_cross_zone_load_balancing = true

  tags = { Name = "${var.environment}-web-alb" }
}

resource "aws_lb_target_group" "web" {
  name     = "${var.environment}-web-tg"
  port     = var.application_port
  protocol = "HTTP"
  vpc_id   = local.vpc_id

  health_check {
    healthy_threshold   = 3
    unhealthy_threshold = 3
    interval            = 30
    timeout             = 5
    path                = "/healthz"
    port                = "traffic-port"
    protocol            = "HTTP"
  }

  tags = { Name = "${var.environment}-web-tg" }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.web.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = data.aws_acm_certificate.issued.arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.web.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

# ============================= Launch Template ==============================

resource "aws_launch_template" "web" {
  name          = "${var.environment}-web-server"
  image_id      = var.custom_ami_id
  instance_type = var.instance_type

  vpc_security_group_ids = [aws_security_group.app.id]

  iam_instance_profile {
    name = aws_iam_instance_profile.ec2.name
  }

  block_device_mappings {
    device_name = "/dev/xvda"
    ebs {
      volume_size           = 25
      volume_type           = "gp3"
      delete_on_termination = true
      encrypted             = true
      kms_key_id            = local.kms_ebs_arn
    }
  }

  monitoring {
    enabled = true
  }

  user_data = base64encode(<<-USERDATA
#!/bin/bash
set -euo pipefail

DB_PASSWORD="${local.db_password}"

cat >> /etc/environment <<ENV
DB_PASSWORD=$DB_PASSWORD
DB_USER=${var.db_username}
DB_NAME=${var.db_name}
DB_HOST=${aws_db_instance.mysql.address}
S3_BUCKET=${local.raw_bucket_name}
S3_BUCKET_URL=https://s3.${var.aws_region}.amazonaws.com/${local.raw_bucket_name}
AWS_REGION=${var.aws_region}
ENVIRONMENT=production
ENV

cp /etc/environment /opt/webapp/.env 2>/dev/null || true

source /etc/environment
export $(cat /etc/environment | xargs)

if [ -f /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl ]; then
  /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
    -a fetch-config -m ec2 \
    -c file:/opt/aws/amazon-cloudwatch-agent/etc/amazon-cloudwatch-agent.json -s
fi

echo "User data completed at $(date)" >> /var/log/user_data.log
USERDATA
  )

  tag_specifications {
    resource_type = "instance"
    tags = {
      Name = "${var.environment}-web-server"
    }
  }

  depends_on = [aws_db_instance.mysql]
}

# ============================= Auto Scaling Group ===========================

resource "aws_autoscaling_group" "web" {
  name                = "${var.environment}-web-asg"
  desired_capacity    = 2
  min_size            = 2
  max_size            = 4
  vpc_zone_identifier = local.public_subnet_ids
  target_group_arns   = [aws_lb_target_group.web.arn]

  launch_template {
    id      = aws_launch_template.web.id
    version = "$Latest"
  }

  tag {
    key                 = "Name"
    value               = "${var.environment}-web-server"
    propagate_at_launch = true
  }
}

# ============================= ASG Scaling Policies =========================

resource "aws_autoscaling_policy" "scale_up" {
  name                   = "${var.environment}-scale-up"
  scaling_adjustment     = 1
  adjustment_type        = "ChangeInCapacity"
  cooldown               = 60
  autoscaling_group_name = aws_autoscaling_group.web.name
}

resource "aws_autoscaling_policy" "scale_down" {
  name                   = "${var.environment}-scale-down"
  scaling_adjustment     = -1
  adjustment_type        = "ChangeInCapacity"
  cooldown               = 60
  autoscaling_group_name = aws_autoscaling_group.web.name
}

# ============================= CloudWatch Alarms ============================

resource "aws_cloudwatch_metric_alarm" "cpu_high" {
  alarm_name          = "${var.environment}-high-cpu"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 1
  metric_name         = "CPUUtilization"
  namespace           = "AWS/EC2"
  period              = 60
  statistic           = "Average"
  threshold           = var.cpu_high_threshold
  alarm_actions       = [aws_autoscaling_policy.scale_up.arn]

  dimensions = {
    AutoScalingGroupName = aws_autoscaling_group.web.name
  }
}

resource "aws_cloudwatch_metric_alarm" "cpu_low" {
  alarm_name          = "${var.environment}-low-cpu"
  comparison_operator = "LessThanThreshold"
  evaluation_periods  = 1
  metric_name         = "CPUUtilization"
  namespace           = "AWS/EC2"
  period              = 60
  statistic           = "Average"
  threshold           = var.cpu_low_threshold
  alarm_actions       = [aws_autoscaling_policy.scale_down.arn]

  dimensions = {
    AutoScalingGroupName = aws_autoscaling_group.web.name
  }
}

# ============================= Route 53 Record ==============================

resource "aws_route53_record" "app" {
  zone_id = local.zone_id
  name    = "${var.environment}.${var.domain_name}"
  type    = "A"

  alias {
    name                   = aws_lb.web.dns_name
    zone_id                = aws_lb.web.zone_id
    evaluate_target_health = true
  }
}
