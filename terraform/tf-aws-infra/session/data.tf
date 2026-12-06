###############################################################################
# Remote state from the foundation stack
###############################################################################
data "terraform_remote_state" "foundation" {
  backend = "s3"

  config = {
    # bucket and dynamodb_table are inherited from the same backend config
    # used by this stack. Key is the foundation state path.
    bucket = "" # Override via -var or backend-config
    key    = "foundation/terraform.tfstate"
    region = var.aws_region
  }
}

locals {
  foundation = data.terraform_remote_state.foundation.outputs

  vpc_id             = local.foundation.vpc_id
  public_subnet_ids  = local.foundation.public_subnet_ids
  private_subnet_ids = local.foundation.private_subnet_ids
  kms_ebs_arn        = local.foundation.kms_key_arns["ebs"]
  kms_rds_arn        = local.foundation.kms_key_arns["rds"]
  kms_s3_arn         = local.foundation.kms_key_arns["s3"]
  kms_secrets_arn    = local.foundation.kms_key_arns["secrets"]
  raw_bucket_name    = local.foundation.raw_bucket_name
  zone_id            = var.route53_zone_id != "" ? var.route53_zone_id : local.foundation.route53_zone_id
}

data "aws_caller_identity" "current" {}

data "aws_acm_certificate" "issued" {
  domain   = "${var.environment}.${var.domain_name}"
  statuses = ["ISSUED"]
}
