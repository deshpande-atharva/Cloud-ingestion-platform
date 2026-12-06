locals {
  default_tags = {
    Project     = "csye6225"
    Environment = var.environment
    ManagedBy   = "terraform"
    Stack       = "foundation"
  }
}
