

# I haveconsolidated policy for the iam role now
# IAM Role
resource "aws_iam_role" "ec2_role" {
  name = "webserver-ec2-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action = "sts:AssumeRole"
      Effect = "Allow"
      Principal = {
        Service = "ec2.amazonaws.com"
      }
    }]
  })
}

# Consolidated Policy (Combines S3, RDS, KMS, and CloudWatch)
resource "aws_iam_policy" "ec2_policy" {
  name        = "EC2-FullAccess-Policy"
  description = "Combined policy for EC2 instance access"
  policy = jsonencode({
    Version = "2012-10-17",
    Statement = [
      # Existing statements (S3, RDS, KMS, CloudWatch)

      {
        Action = [
          "s3:ListBucket",
          "s3:GetObject",
          "s3:PutObject",
          "s3:DeleteObject"
        ],
        Effect = "Allow",
        Resource = [
          aws_s3_bucket.private_bucket.arn,
          "${aws_s3_bucket.private_bucket.arn}/*"
        ]
      },
      # for rds access
      {
        Action   = ["rds:DescribeDBInstances", "rds:Connect"],
        Effect   = "Allow",
        Resource = "*"
      },
      {
        Action = [
          "kms:Encrypt",
          "kms:Decrypt",
          "kms:ReEncrypt*",
          "kms:GenerateDataKey*",
          "kms:DescribeKey",
          "kms:GenerateDataKeyWithoutPlaintext",
          "kms:CreateGrant"
        ],
        Effect = "Allow",
        Resource = [
          aws_kms_key.s3_kms.arn,
          aws_kms_key.ebs.arn,
          aws_kms_key.rds_kms.arn,
          aws_kms_key.secrets_kms.arn
        ]
      },
      # cloudwatch log access
      {
        Action = [
          "logs:CreateLogGroup",
          "logs:CreateLogStream",
          "logs:PutLogEvents",
          "logs:DescribeLogStreams",
          "cloudwatch:PutMetricData"
        ],
        Effect   = "Allow",
        Resource = "*"
      },


      # 🆕 Secrets Manager Access
      {
        Action = [
          "secretsmanager:GetSecretValue"
        ],
        Effect   = "Allow",
        Resource = "*"
      },

      # 🆕 SSM Parameter Store Access
      {
        Action = [
          "ssm:GetParameter",
          "ssm:GetParameters"
        ],
        Effect   = "Allow",
        Resource = "*"
      },
      {
        Action   = ["iam:PassRole"],
        Effect   = "Allow",
        Resource = [aws_iam_role.ec2_role.arn]
      }
    ]
  })
}

# Attach Consolidated Policy
resource "aws_iam_role_policy_attachment" "ec2_policy_attachment" {
  policy_arn = aws_iam_policy.ec2_policy.arn
  role       = aws_iam_role.ec2_role.name
}

# Instance Profile
resource "aws_iam_instance_profile" "ec2_instance_profile" {
  name = "webserver-instance-profile"
  role = aws_iam_role.ec2_role.name
}
