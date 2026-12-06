# data "aws_caller_identity" "current" {}

# # KMS Key for EC2 EBS Encryption
# resource "aws_kms_key" "ebs" {
#   description             = "EBS KMS key"
#   enable_key_rotation     = true
#   rotation_period_in_days = 90
#   policy                  = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "ebs-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowEC2RoleAccessForEBS",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }

# # # KMS key for RDS
# # resource "aws_kms_key" "rds_kms" {
# #   description             = "KMS key for RDS encryption"
# #   deletion_window_in_days = 30
# #   enable_key_rotation     = true
# #   rotation_period_in_days = 90
# # }
# resource "aws_kms_key" "rds_kms" {
#   description             = "KMS key for RDS encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   #   policy = <<EOF
#   # {
#   #   "Version": "2012-10-17",
#   #   "Statement": [
#   #     {
#   #       "Sid": "AllowRootAccountFullAccess",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#   #       },
#   #       "Action": "kms:*",
#   #       "Resource": "*"
#   #     },
#   #     {
#   #       "Sid": "AllowRDSServiceUsage",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "Service": "rds.amazonaws.com"
#   #       },
#   #       "Action": [
#   #         "kms:Encrypt",
#   #         "kms:Decrypt",
#   #         "kms:ReEncrypt*",
#   #         "kms:GenerateDataKey*",
#   #         "kms:DescribeKey"
#   #       ],
#   #       "Resource": "*"
#   #     }
#   #   ]
#   # }
#   # EOF
#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "rds-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowRDSAndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "rds.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }


# # # KMS key for S3
# # resource "aws_kms_key" "s3_kms" {
# #   description             = "KMS key for S3 encryption"
# #   deletion_window_in_days = 30
# #   enable_key_rotation     = true
# #   rotation_period_in_days = 90
# # }
# resource "aws_kms_key" "s3_kms" {
#   description             = "KMS key for S3 encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   #   policy = <<EOF
#   # {
#   #   "Version": "2012-10-17",
#   #   "Statement": [
#   #     {
#   #       "Sid": "AllowRootAccountFullAccess",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#   #       },
#   #       "Action": "kms:*",
#   #       "Resource": "*"
#   #     },
#   #     {
#   #       "Sid": "AllowS3ServiceUsage",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "Service": "s3.amazonaws.com"
#   #       },
#   #       "Action": [
#   #         "kms:Encrypt",
#   #         "kms:Decrypt",
#   #         "kms:ReEncrypt*",
#   #         "kms:GenerateDataKey*",
#   #         "kms:DescribeKey"
#   #       ],
#   #       "Resource": "*"
#   #     }
#   #   ]
#   # }
#   # EOF
#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "s3-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowS3AndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "s3.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF

# }


# # # KMS key for Secrets Manager
# # resource "aws_kms_key" "secrets_kms" {
# #   description             = "KMS key for Secrets Manager encryption"
# #   deletion_window_in_days = 30
# #   enable_key_rotation     = true
# #   rotation_period_in_days = 90
# # }
# resource "aws_kms_key" "secrets_kms" {
#   description             = "KMS key for Secrets Manager encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   #   policy = <<EOF
#   # {
#   #   "Version": "2012-10-17",
#   #   "Statement": [
#   #     {
#   #       "Sid": "AllowRootAccountFullAccess",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#   #       },
#   #       "Action": "kms:*",
#   #       "Resource": "*"
#   #     },
#   #     {
#   #       "Sid": "AllowSecretsManagerServiceUsage",
#   #       "Effect": "Allow",
#   #       "Principal": {
#   #         "Service": "secretsmanager.amazonaws.com"
#   #       },
#   #       "Action": [
#   #         "kms:Encrypt",
#   #         "kms:Decrypt",
#   #         "kms:ReEncrypt*",
#   #         "kms:GenerateDataKey*",
#   #         "kms:DescribeKey"
#   #       ],
#   #       "Resource": "*"
#   #     }
#   #   ]
#   # }
#   # EOF
#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "secrets-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowSecretsManagerAndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "secretsmanager.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF

# }

# # data "aws_caller_identity" "current" {}

# # resource "aws_kms_key" "master" {
# #   description         = "Master KMS key for EBS, RDS, S3, and Secrets Manager"
# #   enable_key_rotation = true

# #   policy = <<EOF
# # {
# #   "Version": "2012-10-17",
# #   "Id": "kms-key-master",
# #   "Statement": [
# #     {
# #       "Sid": "AllowRootAccountFullAccess",
# #       "Effect": "Allow",
# #       "Principal": {
# #         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
# #       },
# #       "Action": "kms:*",
# #       "Resource": "*"
# #     },
# #     {
# #       "Sid": "AllowEC2AndAutoscaling",
# #       "Effect": "Allow",
# #       "Principal": {
# #         "Service": [
# #           "ec2.amazonaws.com",
# #           "autoscaling.amazonaws.com",
# #           "rds.amazonaws.com",
# #           "secretsmanager.amazonaws.com",
# #           "s3.amazonaws.com"
# #         ]
# #       },
# #       "Action": [
# #         "kms:Encrypt",
# #         "kms:Decrypt",
# #         "kms:ReEncrypt*",
# #         "kms:GenerateDataKey*",
# #         "kms:DescribeKey"
# #       ],
# #       "Resource": "*"
# #     },
# #     {
# #       "Sid": "AllowAttachmentForResources",
# #       "Effect": "Allow",
# #       "Principal": {
# #         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
# #       },
# #       "Action": [
# #         "kms:CreateGrant",
# #         "kms:ListGrants",
# #         "kms:RevokeGrant"
# #       ],
# #       "Resource": "*",
# #       "Condition": {
# #         "Bool": {
# #           "kms:GrantIsForAWSResource": "true"
# #         }
# #       }
# #     }
# #   ]
# # }
# # EOF
# # }
# data "aws_caller_identity" "current" {}

# # --------------------
# # KMS Key for EBS (EC2 Root Volumes)
# # --------------------
# resource "aws_kms_key" "ebs" {
#   description             = "KMS key for EBS encryption (EC2 instances)"
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "ebs-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:role/webserver-ec2-role"
#       },
#       "Action": [
#           "kms:Create*",
#           "kms:Describe*",
#           "kms:Enable*",
#           "kms:List*",
#           "kms:Put*",
#           "kms:Update*",
#           "kms:Revoke*",
#           "kms:Disable*",
#           "kms:Get*",
#           "kms:Delete*",
#           "kms:Encrypt",
#           "kms:Decrypt",
#           "kms:ReEncrypt*",
#           "kms:GenerateDataKey*",
#           "kms:DescribeKey",
#           "kms:GenerateDataKeyWithoutPlaintext",
#           "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowAutoScalingServiceAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "Service": "autoscaling.amazonaws.com"
#       },
#       "Action": [
#         "kms:CreateGrant",
#         "kms:ListGrants",
#         "kms:DescribeKey",
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:GenerateDataKeyWithoutPlaintext",
#         "kms:GenerateDataKey*",
#         "kms:ReEncrypt*"
#       ],
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowEC2ServiceAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "Service": "ec2.amazonaws.com"
#       },
#       "Action": [
#         "kms:CreateGrant",
#         "kms:ListGrants",
#         "kms:DescribeKey",
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:GenerateDataKey*",
#         "kms:GenerateDataKeyWithoutPlainText",
#         "kms:ReEncrypt*"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }

# # --------------------
# # KMS Key for RDS
# # --------------------
# resource "aws_kms_key" "rds_kms" {
#   description             = "KMS key for RDS encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "rds-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowRDSAndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "rds.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }

# # --------------------
# # KMS Key for S3
# # --------------------
# resource "aws_kms_key" "s3_kms" {
#   description             = "KMS key for S3 bucket encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "s3-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowS3AndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "s3.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }

# # --------------------
# # KMS Key for Secrets Manager
# # --------------------
# resource "aws_kms_key" "secrets_kms" {
#   description             = "KMS key for Secrets Manager encryption"
#   deletion_window_in_days = 30
#   enable_key_rotation     = true
#   rotation_period_in_days = 90

#   policy = <<EOF
# {
#   "Version": "2012-10-17",
#   "Id": "secrets-key-policy",
#   "Statement": [
#     {
#       "Sid": "AllowRootAccountFullAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root"
#       },
#       "Action": "kms:*",
#       "Resource": "*"
#     },
#     {
#       "Sid": "AllowSecretsManagerAndEC2RoleAccess",
#       "Effect": "Allow",
#       "Principal": {
#         "AWS": [
#           "arn:aws:iam::${data.aws_caller_identity.current.account_id}:role/webserver-ec2-role"
#         ],
#         "Service": "secretsmanager.amazonaws.com"
#       },
#       "Action": [
#         "kms:Encrypt",
#         "kms:Decrypt",
#         "kms:ReEncrypt*",
#         "kms:GenerateDataKey*",
#         "kms:DescribeKey",
#         "kms:CreateGrant"
#       ],
#       "Resource": "*"
#     }
#   ]
# }
# EOF
# }


data "aws_caller_identity" "current" {}

# KMS Key for EC2 EBS Encryption
resource "aws_kms_key" "ebs" {
  description             = "EBS KMS key"
  enable_key_rotation     = true
  rotation_period_in_days = 90
  policy                  = <<EOF
{
    "Id": "key-for-ebs",
    "Version": "2012-10-17",
    "Statement": [
        {
            "Sid": "Enable IAM User Permissions",
            "Effect": "Allow",
            "Principal": {
                "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:root"
            },
            "Action": "kms:*",
            "Resource": "*"
        },
        {
            "Sid": "Allow access for Key Administrators",
            "Effect": "Allow",
            "Principal": {
                "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:root"
            },
            "Action": [
                "kms:Create*",
                "kms:Describe*",
                "kms:Enable*",
                "kms:List*",
                "kms:Put*",
                "kms:Update*",
                "kms:Revoke*",
                "kms:Disable*",
                "kms:Get*",
                "kms:Delete*",
                "kms:TagResource",
                "kms:UntagResource",
                "kms:ScheduleKeyDeletion",
                "kms:CancelKeyDeletion",
                "kms:GenerateDataKey*"
            ],
            "Resource": "*"
        },
        {
            "Sid": "Allow use of the key",
            "Effect": "Allow",
            "Principal": {
                "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:role/aws-service-role/autoscaling.amazonaws.com/AWSServiceRoleForAutoScaling"
            },
            "Action": [
                "kms:Encrypt",
                "kms:Decrypt",
                "kms:ReEncrypt*",
                "kms:GenerateDataKey*",
                "kms:DescribeKey"
            ],
            "Resource": "*"
        },
        {
            "Sid": "Allow attachment of persistent resources",
            "Effect": "Allow",
            "Principal": {
                "AWS": "arn:aws:iam::${data.aws_caller_identity.current.id}:role/aws-service-role/autoscaling.amazonaws.com/AWSServiceRoleForAutoScaling"
            },
            "Action": [
                "kms:CreateGrant",
                "kms:ListGrants",
                "kms:RevokeGrant"
            ],
            "Resource": "*",
            "Condition": {
                "Bool": {
                    "kms:GrantIsForAWSResource": "true"
                }
            }
        }
        
    ]
}
 
EOF
}

# KMS key for RDS
resource "aws_kms_key" "rds_kms" {
  description             = "KMS key for RDS encryption"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  rotation_period_in_days = 90
}

# KMS key for S3
resource "aws_kms_key" "s3_kms" {
  description             = "KMS key for S3 encryption"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  rotation_period_in_days = 90
}

# KMS key for Secrets Manager
resource "aws_kms_key" "secrets_kms" {
  description             = "KMS key for Secrets Manager encryption"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  rotation_period_in_days = 90
}
