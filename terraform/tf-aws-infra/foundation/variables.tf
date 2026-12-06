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

variable "domain_name" {
  description = "Root domain name for Route 53 hosted zone"
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "budget_limit" {
  description = "Monthly budget limit in USD"
  type        = string
  default     = "50"
}

variable "budget_email" {
  description = "Email address for budget alerts"
  type        = string
}
