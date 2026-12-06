# ── GKE Autopilot Cluster (conditional on dr_enabled) ───────────────────────

resource "google_container_cluster" "autopilot" {
  count = var.dr_enabled ? 1 : 0

  provider = google-beta

  name     = "${var.environment}-gke-autopilot"
  location = var.gcp_region

  # Autopilot mode
  enable_autopilot = true

  network    = google_compute_network.main.id
  subnetwork = google_compute_subnetwork.private_a.id

  ip_allocation_policy {
    cluster_secondary_range_name  = "pods"
    services_secondary_range_name = "services"
  }

  # Private cluster configuration
  private_cluster_config {
    enable_private_nodes    = true
    enable_private_endpoint = false
    master_ipv4_cidr_block  = "172.16.0.0/28"
  }

  # Master authorized networks
  master_authorized_networks_config {
    cidr_blocks {
      cidr_block   = "0.0.0.0/0"
      display_name = "All (restrict in production)"
    }
  }

  # Release channel
  release_channel {
    channel = "REGULAR"
  }

  # Workload Identity
  workload_identity_config {
    workload_pool = "${var.gcp_project_id}.svc.id.goog"
  }

  # Network policy
  network_policy {
    enabled  = true
    provider = "CALICO"
  }

  # Deletion protection — disable for dev, enable for production
  deletion_protection = var.environment == "prod" ? true : false

  depends_on = [
    google_compute_subnetwork.private_a,
  ]
}
