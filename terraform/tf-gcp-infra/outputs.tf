output "gke_cluster_endpoint" {
  description = "GKE Autopilot cluster endpoint"
  value       = var.dr_enabled ? google_container_cluster.autopilot[0].endpoint : null
  sensitive   = true
}

output "gke_cluster_name" {
  description = "GKE Autopilot cluster name"
  value       = var.dr_enabled ? google_container_cluster.autopilot[0].name : null
}

output "gcs_raw_bucket" {
  description = "GCS raw bucket name"
  value       = google_storage_bucket.raw.name
}

output "gcs_processed_bucket" {
  description = "GCS processed bucket name"
  value       = google_storage_bucket.processed.name
}

output "gcs_anchor_bucket" {
  description = "GCS anchor bucket name"
  value       = google_storage_bucket.anchor.name
}

output "pubsub_topic" {
  description = "Pub/Sub job-events topic name"
  value       = google_pubsub_topic.job_events.name
}

output "pubsub_topic_id" {
  description = "Pub/Sub job-events topic full ID"
  value       = google_pubsub_topic.job_events.id
}

output "cloud_sql_connection_name" {
  description = "Cloud SQL instance connection name"
  value       = var.dr_db_enabled ? google_sql_database_instance.mysql[0].connection_name : null
}

output "cloud_sql_private_ip" {
  description = "Cloud SQL instance private IP"
  value       = var.dr_db_enabled ? google_sql_database_instance.mysql[0].private_ip_address : null
  sensitive   = true
}

output "lb_ip_address" {
  description = "External load balancer IP address"
  value       = var.dr_enabled ? google_compute_global_address.lb_ip[0].address : null
}

output "vpc_id" {
  description = "VPC network ID"
  value       = google_compute_network.main.id
}
