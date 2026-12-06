resource "random_id" "bucket_suffix" {
  byte_length = 4
}

# ── KMS Keyring + Keys ─────────────────────────────────────────────────────

resource "google_kms_key_ring" "storage" {
  name     = "${var.environment}-storage-keyring"
  location = var.gcp_region
}

resource "google_kms_crypto_key" "raw_bucket_key" {
  name            = "${var.environment}-raw-bucket-key"
  key_ring        = google_kms_key_ring.storage.id
  rotation_period = "7776000s" # 90 days

  lifecycle {
    prevent_destroy = false
  }
}

resource "google_kms_crypto_key" "processed_bucket_key" {
  name            = "${var.environment}-processed-bucket-key"
  key_ring        = google_kms_key_ring.storage.id
  rotation_period = "7776000s"

  lifecycle {
    prevent_destroy = false
  }
}

resource "google_kms_crypto_key" "anchor_bucket_key" {
  name            = "${var.environment}-anchor-bucket-key"
  key_ring        = google_kms_key_ring.storage.id
  rotation_period = "7776000s"

  lifecycle {
    prevent_destroy = false
  }
}

# Grant the GCS service agent permission to use KMS keys
data "google_storage_project_service_account" "gcs_account" {}

resource "google_kms_crypto_key_iam_member" "raw_key_binding" {
  crypto_key_id = google_kms_crypto_key.raw_bucket_key.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = "serviceAccount:${data.google_storage_project_service_account.gcs_account.email_address}"
}

resource "google_kms_crypto_key_iam_member" "processed_key_binding" {
  crypto_key_id = google_kms_crypto_key.processed_bucket_key.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = "serviceAccount:${data.google_storage_project_service_account.gcs_account.email_address}"
}

resource "google_kms_crypto_key_iam_member" "anchor_key_binding" {
  crypto_key_id = google_kms_crypto_key.anchor_bucket_key.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = "serviceAccount:${data.google_storage_project_service_account.gcs_account.email_address}"
}

# ── Raw Bucket ──────────────────────────────────────────────────────────────

resource "google_storage_bucket" "raw" {
  name          = "${var.environment}-raw-${random_id.bucket_suffix.hex}"
  location      = var.gcp_region
  force_destroy = var.environment != "prod"

  uniform_bucket_level_access = true

  versioning {
    enabled = true
  }

  retention_policy {
    retention_period = 2592000 # 30 days in seconds
  }

  encryption {
    default_kms_key_name = google_kms_crypto_key.raw_bucket_key.id
  }

  lifecycle_rule {
    condition {
      age = 90
    }
    action {
      type          = "SetStorageClass"
      storage_class = "NEARLINE"
    }
  }

  depends_on = [google_kms_crypto_key_iam_member.raw_key_binding]
}

# ── Processed Bucket ────────────────────────────────────────────────────────

resource "google_storage_bucket" "processed" {
  name          = "${var.environment}-processed-${random_id.bucket_suffix.hex}"
  location      = var.gcp_region
  force_destroy = var.environment != "prod"

  uniform_bucket_level_access = true

  versioning {
    enabled = true
  }

  encryption {
    default_kms_key_name = google_kms_crypto_key.processed_bucket_key.id
  }

  depends_on = [google_kms_crypto_key_iam_member.processed_key_binding]
}

# ── Anchor Bucket (7-year retention) ────────────────────────────────────────

resource "google_storage_bucket" "anchor" {
  name          = "${var.environment}-anchor-${random_id.bucket_suffix.hex}"
  location      = var.gcp_region
  force_destroy = false

  uniform_bucket_level_access = true

  versioning {
    enabled = true
  }

  retention_policy {
    retention_period = 220752000 # 7 years in seconds (7 * 365.25 * 86400)
  }

  encryption {
    default_kms_key_name = google_kms_crypto_key.anchor_bucket_key.id
  }

  depends_on = [google_kms_crypto_key_iam_member.anchor_key_binding]
}
