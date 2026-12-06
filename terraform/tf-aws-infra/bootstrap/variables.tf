variable "github_org" {
  description = "GitHub organization or username that owns the repository"
  type        = string
}

variable "repo_name" {
  description = "GitHub repository name for OIDC trust"
  type        = string
}

variable "aws_region" {
  description = "AWS region where resources will be deployed"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Deployment environment (dev, demo, prod)"
  type        = string
  default     = "dev"
}
