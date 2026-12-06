resource "random_uuid" "bucket_name" {}

resource "aws_s3_bucket" "private_bucket" {
  bucket        = random_uuid.bucket_name.result
  force_destroy = true # Allows Terraform to delete the bucket even if it's not empty
  # acl           = "private"

  server_side_encryption_configuration {
    rule {
      apply_server_side_encryption_by_default {
        kms_master_key_id = aws_kms_key.s3_kms.arn
        sse_algorithm     = "aws:kms"
      }
    }
  }

  tags = {
    Name        = "Private S3 Bucket"
    Environment = "Production"
  }
}



# Create a KMS Key for S3 Encryption
# resource "aws_kms_key" "s3_kms_key" {
#   description             = "KMS key for S3 bucket encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
# }

# Attach alias to KMS key
# resource "aws_kms_alias" "s3_kms_alias" {
#   name          = "alias/s3-bucket-key"
#   target_key_id = aws_kms_key.s3_kms_key.key_id
# }

# Apply Server-Side Encryption using KMS Key
# resource "aws_s3_bucket_server_side_encryption_configuration" "encryption" {
#   bucket = aws_s3_bucket.private_bucket.id

#   rule {
#     apply_server_side_encryption_by_default {
#       sse_algorithm     = "aws:kms"
#       kms_master_key_id = aws_kms_key.s3_kms_key.arn
#     }
#   }
# }

# Define S3 Lifecycle Policy (Optional)
resource "aws_s3_bucket_lifecycle_configuration" "lifecycle" {
  bucket = aws_s3_bucket.private_bucket.id

  rule {
    id     = "transition-to-ia"
    status = "Enabled"

    filter {
      prefix = "" # Applies to all objects
    }

    transition {
      days          = 30
      storage_class = "STANDARD_IA"
    }
  }
}

# Output bucket name

