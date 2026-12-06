output "vpc_id" {
  description = "VPC ID"
  value       = aws_vpc.main.id
}

output "public_subnet_ids" {
  description = "List of public subnet IDs"
  value       = aws_subnet.public[*].id
}

output "private_subnet_ids" {
  description = "List of private subnet IDs"
  value       = aws_subnet.private[*].id
}

output "raw_bucket_name" {
  description = "Name of the raw S3 bucket (Object Lock enabled)"
  value       = aws_s3_bucket.raw.id
}

output "processed_bucket_name" {
  description = "Name of the processed S3 bucket"
  value       = aws_s3_bucket.processed.id
}

output "ecr_webapp_url" {
  description = "ECR repository URL for the webapp image"
  value       = aws_ecr_repository.webapp.repository_url
}

output "ecr_workers_url" {
  description = "ECR repository URL for the workers image"
  value       = aws_ecr_repository.workers.repository_url
}

output "ecr_clamav_url" {
  description = "ECR repository URL for the clamav image"
  value       = aws_ecr_repository.clamav.repository_url
}

output "kms_key_arns" {
  description = "Map of KMS key ARNs (ebs, rds, s3, secrets)"
  value = {
    ebs     = aws_kms_key.ebs.arn
    rds     = aws_kms_key.rds.arn
    s3      = aws_kms_key.s3.arn
    secrets = aws_kms_key.secrets.arn
  }
}

output "route53_zone_id" {
  description = "Route 53 hosted zone ID"
  value       = aws_route53_zone.main.zone_id
}

output "route53_zone_name_servers" {
  description = "Route 53 name servers (delegate from registrar)"
  value       = aws_route53_zone.main.name_servers
}

output "nat_gateway_id" {
  description = "NAT Gateway ID"
  value       = aws_nat_gateway.nat.id
}
