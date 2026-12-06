variable "aws_region" {
  description = "AWS region where resources will be deployed"
  default     = "us-east-1"
}

variable "aws_profile" {
  description = "AWS CLI profile to use"
  default     = "dev"
}

variable "vpc_cidr_block" {
  description = "CIDR block for the VPC"
  default     = "10.0.0.0/16"
}

variable "num_azs" {
  description = "Number of Availability Zones to use"
  default     = 3
}

variable "pass_fordb" {
  description = "password for db"
  default     = "abc"

}

# provider "aws" {
#   region  = var.aws_region
#   profile = "dev" # Uses AWS CLI profile (set up via `aws configure`)
# }

# variable "aws" {
#   region  = var.aws_region
#   profile = "dev"
# }

variable "custom_ami_id" {
  description = "ID of the custom AMI"
  type        = string
}

variable "instance_type" {
  description = "Type of EC2 instance"
  default     = "t2.micro"
}

variable "application_port" {
  description = "Port on which the application runs"
  type        = number
  default     = 8081 #my application port
}

variable "gcp_project_id" {
  description = "Name of the project"
  default     = "myproject-452005"
}

# variable "gcp_region" {
#   description = "gcp region"
#   default     = "us-east1"
# }

variable "gcp_region" {
  description = "AWS region"
  default     = "us-east1"
}

variable "gcp_instance_type" {
  default = "e2-medium"
}


variable "gcp_zone" {
  description = "Zone of the project in GCP"
  default     = "us-east1-b"
}

variable "gcp_image_name" {
  description = "The name to assign to the custom image"
  default     = "webapp-1741712868"
}

variable "gcp_disk_type" {
  description = "The type of disk to use"
  default     = "pd-standard"
}

variable "gcp_disk_size" {
  description = "The size of the disk in GB"
  default     = 100
}


variable "domain_name" {
  description = "The domain name for the web application"
  type        = string
}

variable "route53_zone_id" {
  description = "The Route 53 Hosted Zone ID"
  type        = string
}

# output "s3_bucket_name" {
#   value = aws_s3_bucket.private_bucket.id
# }

# # Output KMS Key ARN
# output "s3_kms_key_arn" {
#   value = aws_kms_key.s3_kms_key.arn
# }


variable "cpu_high_threshold" {
  description = "Threshold for high CPU alarm"
  type        = number
  default     = 19
}



variable "cpu_low_threshold" {
  description = "Threshold for low CPU alarm"
  type        = number
  default     = 16
}
variable "env" {
  description = "dev or demo"
}
