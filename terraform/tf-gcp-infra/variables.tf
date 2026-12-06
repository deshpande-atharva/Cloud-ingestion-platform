variable "gcp_project_id" {
  description = "GCP project ID"
  type        = string
}

variable "gcp_region" {
  description = "GCP region for resource deployment"
  type        = string
  default     = "us-east1"
}

variable "environment" {
  description = "Deployment environment (dev, demo, prod)"
  type        = string
  default     = "dev"
}

variable "domain_name" {
  description = "Domain name for the application"
  type        = string
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC primary range"
  type        = string
  default     = "10.1.0.0/16"
}

variable "dr_enabled" {
  description = "Enable DR GKE cluster and load balancer resources"
  type        = bool
  default     = false
}

variable "dr_db_enabled" {
  description = "Enable DR Cloud SQL database"
  type        = bool
  default     = false
}
