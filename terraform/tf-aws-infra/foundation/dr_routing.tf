# ── DR Failover — Route 53 Health Checks and Failover Records ───────────────

variable "gcp_lb_ip" {
  description = "GCP load balancer external IP address for DR failover"
  type        = string
  default     = ""
}

variable "dr_domain_name" {
  description = "Domain name for DR failover routing"
  type        = string
  default     = ""
}

variable "dr_route53_zone_id" {
  description = "Route 53 hosted zone ID for DR records"
  type        = string
  default     = ""
}

variable "aws_alb_dns_name" {
  description = "AWS ALB DNS name for primary health check"
  type        = string
  default     = ""
}

variable "dr_enabled" {
  description = "Enable DR routing resources"
  type        = bool
  default     = false
}

# ── Health Check: AWS ALB ────────────────────────────────────────────────────

resource "aws_route53_health_check" "aws_primary" {
  count = var.dr_enabled ? 1 : 0

  fqdn              = var.aws_alb_dns_name
  port               = 443
  type               = "HTTPS"
  resource_path      = "/v2/regional-health"
  failure_threshold  = 3
  request_interval   = 10
  measure_latency    = true

  tags = {
    Name        = "aws-primary-health-check"
    Environment = "dr"
  }
}

# ── Health Check: GCP Load Balancer ──────────────────────────────────────────

resource "aws_route53_health_check" "gcp_secondary" {
  count = var.dr_enabled ? 1 : 0

  ip_address         = var.gcp_lb_ip
  port               = 443
  type               = "HTTPS"
  resource_path      = "/v2/regional-health"
  failure_threshold  = 3
  request_interval   = 10
  measure_latency    = true

  tags = {
    Name        = "gcp-secondary-health-check"
    Environment = "dr"
  }
}

# ── Failover Record Set: PRIMARY (AWS) ──────────────────────────────────────

resource "aws_route53_record" "primary_failover" {
  count = var.dr_enabled ? 1 : 0

  zone_id = var.dr_route53_zone_id
  name    = var.dr_domain_name
  type    = "A"

  alias {
    name                   = var.aws_alb_dns_name
    zone_id                = var.dr_route53_zone_id
    evaluate_target_health = true
  }

  set_identifier = "primary"

  failover_routing_policy {
    type = "PRIMARY"
  }

  health_check_id = aws_route53_health_check.aws_primary[0].id
}

# ── Failover Record Set: SECONDARY (GCP) ───────────────────────────────────

resource "aws_route53_record" "secondary_failover" {
  count = var.dr_enabled ? 1 : 0

  zone_id = var.dr_route53_zone_id
  name    = var.dr_domain_name
  type    = "A"
  ttl     = 60

  records = [var.gcp_lb_ip]

  set_identifier = "secondary"

  failover_routing_policy {
    type = "SECONDARY"
  }

  health_check_id = aws_route53_health_check.gcp_secondary[0].id
}
