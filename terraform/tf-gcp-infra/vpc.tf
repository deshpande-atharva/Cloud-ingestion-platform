resource "google_compute_network" "main" {
  name                    = "${var.environment}-vpc"
  auto_create_subnetworks = false
  routing_mode            = "REGIONAL"
}

# ── Private Subnets ─────────────────────────────────────────────────────────

resource "google_compute_subnetwork" "private_a" {
  name          = "${var.environment}-private-a"
  ip_cidr_range = cidrsubnet(var.vpc_cidr, 8, 1)
  region        = var.gcp_region
  network       = google_compute_network.main.id

  private_ip_google_access = true

  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = "10.10.0.0/16"
  }

  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = "10.20.0.0/20"
  }
}

resource "google_compute_subnetwork" "private_b" {
  name          = "${var.environment}-private-b"
  ip_cidr_range = cidrsubnet(var.vpc_cidr, 8, 2)
  region        = var.gcp_region
  network       = google_compute_network.main.id

  private_ip_google_access = true
}

# ── Cloud Router + Cloud NAT ────────────────────────────────────────────────

resource "google_compute_router" "router" {
  name    = "${var.environment}-router"
  region  = var.gcp_region
  network = google_compute_network.main.id
}

resource "google_compute_router_nat" "nat" {
  name                               = "${var.environment}-nat"
  router                             = google_compute_router.router.name
  region                             = var.gcp_region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"

  log_config {
    enable = true
    filter = "ERRORS_ONLY"
  }
}

# ── Firewall Rules ──────────────────────────────────────────────────────────

resource "google_compute_firewall" "allow_internal" {
  name    = "${var.environment}-allow-internal"
  network = google_compute_network.main.id

  allow {
    protocol = "tcp"
    ports    = ["0-65535"]
  }

  allow {
    protocol = "udp"
    ports    = ["0-65535"]
  }

  allow {
    protocol = "icmp"
  }

  source_ranges = [var.vpc_cidr, "10.10.0.0/16", "10.20.0.0/20"]
  priority      = 1000
}

resource "google_compute_firewall" "allow_health_checks" {
  name    = "${var.environment}-allow-health-checks"
  network = google_compute_network.main.id

  allow {
    protocol = "tcp"
    ports    = ["8081", "443", "80"]
  }

  # Google Cloud health check IP ranges
  source_ranges = [
    "35.191.0.0/16",
    "130.211.0.0/22",
  ]

  target_tags = ["gke-node", "web-server"]
  priority    = 900
}
