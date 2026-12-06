# ── Main Topic ──────────────────────────────────────────────────────────────

resource "google_pubsub_topic" "job_events" {
  name = "${var.environment}-job-events"

  message_retention_duration = "604800s" # 7 days

  labels = {
    environment = var.environment
  }
}

# ── Dead-Letter Topic ──────────────────────────────────────────────────────

resource "google_pubsub_topic" "job_events_dlq" {
  name = "${var.environment}-job-events-dlq"

  labels = {
    environment = var.environment
    purpose     = "dead-letter"
  }
}

# Dead-letter subscription to retain failed messages
resource "google_pubsub_subscription" "dlq_store" {
  name  = "${var.environment}-sub-dlq-store"
  topic = google_pubsub_topic.job_events_dlq.id

  message_retention_duration = "604800s"
  retain_acked_messages      = true
  ack_deadline_seconds       = 60
  expiration_policy {
    ttl = ""
  }
}

# Grant Pub/Sub publisher role on DLQ topic to the Pub/Sub service account
data "google_project" "current" {}

resource "google_pubsub_topic_iam_member" "dlq_publisher" {
  topic  = google_pubsub_topic.job_events_dlq.id
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_subscription_iam_member" "dlq_subscriber" {
  subscription = google_pubsub_subscription.dlq_store.id
  role         = "roles/pubsub.subscriber"
  member       = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

# ── Per-Stage Subscriptions ─────────────────────────────────────────────────

locals {
  stages = {
    validate  = "attributes.stage = \"validate\""
    scan      = "attributes.stage = \"scan\""
    extract   = "attributes.stage = \"extract\""
    thumbnail = "attributes.stage = \"thumbnail\""
    redact    = "attributes.stage = \"redact\""
    finalize  = "attributes.stage = \"finalize\""
    reconcile = "attributes.stage = \"reconcile\""
  }
}

resource "google_pubsub_subscription" "stage" {
  for_each = local.stages

  name  = "${var.environment}-sub-${each.key}"
  topic = google_pubsub_topic.job_events.id

  ack_deadline_seconds       = 30
  message_retention_duration = "604800s"
  retain_acked_messages      = false

  filter = each.value

  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.job_events_dlq.id
    max_delivery_attempts = 5
  }

  retry_policy {
    minimum_backoff = "10s"
    maximum_backoff = "600s"
  }

  expiration_policy {
    ttl = ""
  }

  labels = {
    environment = var.environment
    stage       = each.key
  }
}
