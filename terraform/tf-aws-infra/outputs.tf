output "vpc_id" {
  value = aws_vpc.main.id
}

output "public_subnets" {
  value = aws_subnet.public[*].id
}

output "private_subnets" {
  value = aws_subnet.private[*].id
}

output "iam_instance_profile_name" {
  value = aws_iam_instance_profile.ec2_instance_profile.name
}


output "rds_endpoint" {
  description = "RDS database endpoint URL"
  value       = aws_db_instance.rds.endpoint
}

output "db_user" {
  description = "Database username"
  value       = aws_db_instance.rds.username
}

output "db_password" {
  description = "Database password (sensitive)"
  value       = random_password.db_password.result
  sensitive   = true
}

output "s3_bucket_url" {
  description = "S3 bucket URL"
  value       = "https://${aws_s3_bucket.private_bucket.bucket}.s3.amazonaws.com"
}

output "s3_bucket_name" {
  description = "S3 bucket name"
  value       = aws_s3_bucket.private_bucket.id
}

output "s3_kms_key_arn" {
  description = "KMS key ARN for S3 encryption"
  value       = aws_kms_key.s3_kms.arn
}

output "rds_port" {
  description = "Port on which the RDS MySQL instance is running"
  value       = 3306 # Default MySQL port
}

output "s3_bucket_region" {
  description = "AWS region where the S3 bucket is located"
  value       = aws_s3_bucket.private_bucket.region
}

# output "instance_public_ip" {
#   value = aws_instance.web_server.public_ip
# }

# output "instance_public_ips" {
#   value = flatten([
#     for instance in web_server_template.instances : instance.public_ip
#   ])
# }



output "Enivronment_for_logger" {
  description = "value of logging needs to be set"
  value       = "production"
}
