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

variable "custom_ami_id" {
  description = "ID of the custom AMI for the launch template"
  type        = string
}

variable "instance_type" {
  description = "EC2 instance type for the ASG"
  type        = string
  default     = "t2.micro"
}

variable "application_port" {
  description = "Port on which the application listens"
  type        = number
  default     = 8081
}

variable "domain_name" {
  description = "Root domain name (must match foundation stack)"
  type        = string
}

variable "route53_zone_id" {
  description = "Route 53 hosted zone ID (from foundation stack output or manual override)"
  type        = string
  default     = ""
}

variable "db_snapshot_id" {
  description = "RDS snapshot identifier to restore from (leave empty for a fresh database)"
  type        = string
  default     = ""
}

variable "cpu_high_threshold" {
  description = "CPU utilization percentage that triggers scale-up"
  type        = number
  default     = 19
}

variable "cpu_low_threshold" {
  description = "CPU utilization percentage that triggers scale-down"
  type        = number
  default     = 16
}

variable "db_name" {
  description = "Name of the MySQL database"
  type        = string
  default     = "csye6225"
}

variable "db_username" {
  description = "Master username for the RDS instance"
  type        = string
  default     = "csye6225"
}
