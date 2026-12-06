# This file sets up AWS provider configuration to allow Terraform to interact with AWS.

provider "aws" {
  region  = var.aws_region
  profile = var.aws_profile # Uses AWS CLI profile (set up via `aws configure`)
}

# provider "google" {
#   # credentials = file("C:/path/to/your/service-account-file.json")
#   project = var.gcp_project_id
#   region  = var.gcp_region
# }
