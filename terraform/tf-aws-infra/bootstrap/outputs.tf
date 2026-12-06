output "state_bucket_name" {
  description = "S3 bucket used for Terraform remote state"
  value       = aws_s3_bucket.tf_state.id
}

output "lock_table_name" {
  description = "DynamoDB table used for Terraform state locking"
  value       = aws_dynamodb_table.tf_lock.name
}

output "ci_role_arn" {
  description = "IAM role ARN for CI (terraform apply via GitHub Actions)"
  value       = aws_iam_role.ci_apply.arn
}

output "ci_plan_role_arn" {
  description = "IAM role ARN for CI (terraform plan via GitHub Actions)"
  value       = aws_iam_role.ci_plan.arn
}

output "oidc_provider_arn" {
  description = "GitHub Actions OIDC provider ARN"
  value       = aws_iam_openid_connect_provider.github.arn
}
