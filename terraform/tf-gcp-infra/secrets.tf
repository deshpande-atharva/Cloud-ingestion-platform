# ── KMS for Secret Encryption ───────────────────────────────────────────────

resource "google_kms_crypto_key" "secrets_key" {
  name            = "${var.environment}-secrets-key"
  key_ring        = google_kms_key_ring.storage.id
  rotation_period = "7776000s"

  lifecycle {
    prevent_destroy = false
  }
}

# ── Secret Manager Secrets ──────────────────────────────────────────────────

resource "google_secret_manager_secret" "db_password" {
  secret_id = "${var.environment}-db-password"

  replication {
    user_managed {
      replicas {
        location = var.gcp_region
        customer_managed_encryption {
          kms_key_name = google_kms_crypto_key.secrets_key.id
        }
      }
    }
  }

  labels = {
    environment = var.environment
  }
}

resource "google_secret_manager_secret_version" "db_password" {
  count  = var.dr_db_enabled ? 1 : 0
  secret = google_secret_manager_secret.db_password.id

  secret_data = jsonencode({
    username = "csye6225"
    password = random_password.db_password[0].result
    host     = google_sql_database_instance.mysql[0].private_ip_address
    port     = 3306
    database = "csye6225"
  })
}

resource "google_secret_manager_secret" "app_config" {
  secret_id = "${var.environment}-app-config"

  replication {
    user_managed {
      replicas {
        location = var.gcp_region
        customer_managed_encryption {
          kms_key_name = google_kms_crypto_key.secrets_key.id
        }
      }
    }
  }

  labels = {
    environment = var.environment
  }
}

resource "google_secret_manager_secret_version" "app_config" {
  secret = google_secret_manager_secret.app_config.id

  secret_data = jsonencode({
    CLOUD_PROVIDER   = "gcp"
    GCS_RAW_BUCKET   = google_storage_bucket.raw.name
    GCS_PROC_BUCKET  = google_storage_bucket.processed.name
    GCS_ANCHOR_BUCKET = google_storage_bucket.anchor.name
    PUBSUB_TOPIC     = google_pubsub_topic.job_events.name
    GCP_PROJECT_ID   = var.gcp_project_id
    GCP_REGION       = var.gcp_region
    PLATFORM_ROLE    = "standby"
  })
}

# ── IAM: Grant GKE workload identity access to secrets ──────────────────────

resource "google_secret_manager_secret_iam_member" "db_password_accessor" {
  count = var.dr_enabled ? 1 : 0

  secret_id = google_secret_manager_secret.db_password.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.gcp_project_id}.svc.id.goog[default/webapp-sa]"
}

resource "google_secret_manager_secret_iam_member" "app_config_accessor" {
  count = var.dr_enabled ? 1 : 0

  secret_id = google_secret_manager_secret.app_config.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${var.gcp_project_id}.svc.id.goog[default/webapp-sa]"
}
