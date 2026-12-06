# ── External Application Load Balancer (conditional on dr_enabled) ──────────

# Reserve a static external IP
resource "google_compute_global_address" "lb_ip" {
  count = var.dr_enabled ? 1 : 0
  name  = "${var.environment}-lb-ip"
}

# Google-managed SSL certificate
resource "google_compute_managed_ssl_certificate" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name = "${var.environment}-webapp-cert"

  managed {
    domains = ["gcp.${var.domain_name}"]
  }
}

# Health check on /v2/regional-health
resource "google_compute_health_check" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name                = "${var.environment}-webapp-health"
  check_interval_sec  = 10
  timeout_sec         = 5
  healthy_threshold   = 2
  unhealthy_threshold = 3

  http_health_check {
    port         = 8081
    request_path = "/v2/regional-health"
  }
}

# Network Endpoint Group for GKE
resource "google_compute_network_endpoint_group" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name         = "${var.environment}-webapp-neg"
  network      = google_compute_network.main.id
  subnetwork   = google_compute_subnetwork.private_a.id
  default_port = 8081
  zone         = "${var.gcp_region}-b"

  network_endpoint_type = "GCE_VM_IP_PORT"
}

# Backend service
resource "google_compute_backend_service" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name                  = "${var.environment}-webapp-backend"
  protocol              = "HTTP"
  port_name             = "http"
  timeout_sec           = 30
  load_balancing_scheme = "EXTERNAL_MANAGED"

  health_checks = [google_compute_health_check.webapp[0].id]

  backend {
    group           = google_compute_network_endpoint_group.webapp[0].id
    balancing_mode  = "RATE"
    max_rate        = 100
    capacity_scaler = 1.0
  }

  log_config {
    enable      = true
    sample_rate = 1.0
  }
}

# URL map
resource "google_compute_url_map" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name            = "${var.environment}-webapp-url-map"
  default_service = google_compute_backend_service.webapp[0].id
}

# HTTPS proxy
resource "google_compute_target_https_proxy" "webapp" {
  count = var.dr_enabled ? 1 : 0

  name             = "${var.environment}-webapp-https-proxy"
  url_map          = google_compute_url_map.webapp[0].id
  ssl_certificates = [google_compute_managed_ssl_certificate.webapp[0].id]
}

# Global forwarding rule
resource "google_compute_global_forwarding_rule" "webapp_https" {
  count = var.dr_enabled ? 1 : 0

  name                  = "${var.environment}-webapp-https-rule"
  target                = google_compute_target_https_proxy.webapp[0].id
  port_range            = "443"
  ip_address            = google_compute_global_address.lb_ip[0].address
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

# HTTP to HTTPS redirect
resource "google_compute_url_map" "redirect" {
  count = var.dr_enabled ? 1 : 0

  name = "${var.environment}-webapp-http-redirect"

  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  count = var.dr_enabled ? 1 : 0

  name    = "${var.environment}-webapp-http-proxy"
  url_map = google_compute_url_map.redirect[0].id
}

resource "google_compute_global_forwarding_rule" "webapp_http" {
  count = var.dr_enabled ? 1 : 0

  name                  = "${var.environment}-webapp-http-rule"
  target                = google_compute_target_http_proxy.redirect[0].id
  port_range            = "80"
  ip_address            = google_compute_global_address.lb_ip[0].address
  load_balancing_scheme = "EXTERNAL_MANAGED"
}
