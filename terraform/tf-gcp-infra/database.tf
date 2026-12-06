# ── Cloud SQL for MySQL (conditional on dr_db_enabled) ──────────────────────

resource "random_password" "db_password" {
  count   = var.dr_db_enabled ? 1 : 0
  length  = 24
  special = false
}

resource "google_compute_global_address" "db_private_ip" {
  count = var.dr_db_enabled ? 1 : 0

  name          = "${var.environment}-db-private-ip"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 20
  network       = google_compute_network.main.id
}

resource "google_service_networking_connection" "db_private_vpc" {
  count = var.dr_db_enabled ? 1 : 0

  network                 = google_compute_network.main.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.db_private_ip[0].name]
}

resource "google_sql_database_instance" "mysql" {
  count = var.dr_db_enabled ? 1 : 0

  name             = "${var.environment}-csye6225-mysql"
  database_version = "MYSQL_8_0"
  region           = var.gcp_region

  deletion_protection = var.environment == "prod" ? true : false

  settings {
    tier              = "db-n1-standard-2"
    availability_type = "REGIONAL"
    disk_type         = "PD_SSD"
    disk_size         = 20
    disk_autoresize   = true

    backup_configuration {
      enabled                        = true
      binary_log_enabled             = true
      start_time                     = "03:00"
      transaction_log_retention_days = 7

      backup_retention_settings {
        retained_backups = 14
      }
    }

    ip_configuration {
      ipv4_enabled                                  = false
      private_network                               = google_compute_network.main.id
      enable_private_path_for_google_cloud_services = true
    }

    database_flags {
      name  = "character_set_server"
      value = "utf8mb4"
    }

    database_flags {
      name  = "default_time_zone"
      value = "+00:00"
    }

    maintenance_window {
      day          = 7
      hour         = 4
      update_track = "stable"
    }

    insights_config {
      query_insights_enabled  = true
      record_application_tags = true
      record_client_address   = false
    }
  }

  depends_on = [google_service_networking_connection.db_private_vpc]
}

resource "google_sql_database" "csye6225" {
  count     = var.dr_db_enabled ? 1 : 0
  name      = "csye6225"
  instance  = google_sql_database_instance.mysql[0].name
  charset   = "utf8mb4"
  collation = "utf8mb4_unicode_ci"
}

resource "google_sql_user" "app_user" {
  count    = var.dr_db_enabled ? 1 : 0
  name     = "csye6225"
  instance = google_sql_database_instance.mysql[0].name
  password = random_password.db_password[0].result
  host     = "%"
}
