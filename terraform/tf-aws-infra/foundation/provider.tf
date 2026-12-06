terraform {
  required_version = ">= 1.5.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  backend "s3" {
    # Values injected via -backend-config or backend.hcl:
    #   bucket         = "<bootstrap state_bucket_name output>"
    #   dynamodb_table = "<bootstrap lock_table_name output>"
    key    = "foundation/terraform.tfstate"
    region = "us-east-1"
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = local.default_tags
  }
}
