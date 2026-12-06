###############################################################################
# Compliance — Object Lock, Break-glass IAM, Processed lifecycle,
#              Audit-anchor bucket, CloudTrail with S3 data events
###############################################################################

# ============================= Raw Bucket Object Lock (365 days) ==============
# The raw bucket's object lock configuration is defined in main.tf
# (aws_s3_bucket_object_lock_configuration.raw) with GOVERNANCE mode, 365 days.

# ============================= Break-glass IAM Role ===========================

resource "aws_iam_role" "break_glass" {
  name = "${var.environment}-break-glass-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowAssumeWithMFA"
        Effect = "Allow"
        Principal = {
          AWS = "arn:aws:iam::${local.account_id}:root"
        }
        Action = "sts:AssumeRole"
        Condition = {
          Bool = {
            "aws:MultiFactorAuthPresent" = "true"
          }
          NumericLessThan = {
            "aws:MultiFactorAuthAge" = "3600"
          }
        }
      }
    ]
  })

  tags = { Name = "${var.environment}-break-glass-role" }
}

resource "aws_iam_role_policy" "break_glass_bypass" {
  name = "${var.environment}-break-glass-bypass-governance"
  role = aws_iam_role.break_glass.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AllowBypassGovernanceRetention"
        Effect = "Allow"
        Action = [
          "s3:BypassGovernanceRetention"
        ]
        Resource = [
          "${aws_s3_bucket.raw.arn}",
          "${aws_s3_bucket.raw.arn}/*"
        ]
        Condition = {
          Bool = {
            "aws:MultiFactorAuthPresent" = "true"
          }
        }
      }
    ]
  })
}

# ============================= Processed Bucket Lifecycle =====================

resource "aws_s3_bucket_lifecycle_configuration" "processed_compliance" {
  bucket = aws_s3_bucket.processed.id

  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"

    filter {
      prefix = ""
    }

    noncurrent_version_expiration {
      noncurrent_days = 90
    }
  }
}

# ============================= Audit-Anchor Bucket ============================

resource "aws_s3_bucket" "audit_anchor" {
  bucket = "${var.environment}-csye6225-audit-anchor-${local.account_id}"

  object_lock_enabled = true
  force_destroy       = false

  tags = { Name = "${var.environment}-audit-anchor-bucket" }
}

resource "aws_s3_bucket_versioning" "audit_anchor" {
  bucket = aws_s3_bucket.audit_anchor.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_object_lock_configuration" "audit_anchor" {
  bucket = aws_s3_bucket.audit_anchor.id

  rule {
    default_retention {
      mode  = "GOVERNANCE"
      years = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.audit_anchor]
}

resource "aws_s3_bucket_server_side_encryption_configuration" "audit_anchor" {
  bucket = aws_s3_bucket.audit_anchor.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.s3.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "audit_anchor" {
  bucket = aws_s3_bucket.audit_anchor.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ============================= CloudTrail =====================================

# ----- CloudTrail log bucket (locked, with lifecycle) -------------------------

resource "aws_s3_bucket" "cloudtrail_logs" {
  bucket        = "${var.environment}-csye6225-cloudtrail-logs-${local.account_id}"
  force_destroy = false

  tags = { Name = "${var.environment}-cloudtrail-logs-bucket" }
}

resource "aws_s3_bucket_versioning" "cloudtrail_logs" {
  bucket = aws_s3_bucket.cloudtrail_logs.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "cloudtrail_logs" {
  bucket = aws_s3_bucket.cloudtrail_logs.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.s3.arn
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "cloudtrail_logs" {
  bucket = aws_s3_bucket.cloudtrail_logs.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_lifecycle_configuration" "cloudtrail_logs" {
  bucket = aws_s3_bucket.cloudtrail_logs.id

  rule {
    id     = "transition-to-glacier"
    status = "Enabled"

    filter {
      prefix = ""
    }

    transition {
      days          = 90
      storage_class = "GLACIER"
    }

    expiration {
      days = 2555 # ~7 years
    }
  }
}

resource "aws_s3_bucket_policy" "cloudtrail_logs" {
  bucket = aws_s3_bucket.cloudtrail_logs.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AWSCloudTrailAclCheck"
        Effect = "Allow"
        Principal = {
          Service = "cloudtrail.amazonaws.com"
        }
        Action   = "s3:GetBucketAcl"
        Resource = aws_s3_bucket.cloudtrail_logs.arn
      },
      {
        Sid    = "AWSCloudTrailWrite"
        Effect = "Allow"
        Principal = {
          Service = "cloudtrail.amazonaws.com"
        }
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.cloudtrail_logs.arn}/AWSLogs/${local.account_id}/*"
        Condition = {
          StringEquals = {
            "s3:x-amz-acl" = "bucket-owner-full-control"
          }
        }
      }
    ]
  })
}

# ----- CloudTrail with S3 data events ----------------------------------------

resource "aws_cloudtrail" "compliance" {
  name                          = "${var.environment}-compliance-trail"
  s3_bucket_name                = aws_s3_bucket.cloudtrail_logs.id
  include_global_service_events = true
  is_multi_region_trail         = false
  enable_log_file_validation    = true

  event_selector {
    read_write_type           = "All"
    include_management_events = true

    data_resource {
      type   = "AWS::S3::Object"
      values = [
        "${aws_s3_bucket.raw.arn}/",
        "${aws_s3_bucket.processed.arn}/"
      ]
    }
  }

  depends_on = [aws_s3_bucket_policy.cloudtrail_logs]

  tags = { Name = "${var.environment}-compliance-trail" }
}
