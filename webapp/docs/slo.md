# Service Level Objectives

## SLO-1: Ingest Availability

**Description:** The proportion of non-5xx responses served by the ingest API over a rolling 30-day window.

**SLI Definition (PromQL):**

```promql
# 5-minute error ratio
slo:ingest_availability:ratio_rate5m =
  sum(rate(http_server_duration_seconds_count{route=~"/v2/.*", status_code!~"5.."}[5m]))
  /
  sum(rate(http_server_duration_seconds_count{route=~"/v2/.*"}[5m]))
```

**Target:** 99.5%

**Window:** 30 days (rolling)

**Error Budget:** 0.5% = ~3.6 hours/month

**Burn-Rate Alert Thresholds:**

| Severity | Burn Rate | Long Window | Short Window |
|----------|-----------|-------------|--------------|
| page     | 14.4x     | 1h          | 5m           |
| page     | 6x        | 6h          | 30m          |
| ticket   | 1x        | 3d          | 6h           |

---

## SLO-2: Ingest Latency

**Description:** The proportion of create and complete requests that finish within acceptable latency thresholds.

**SLI Definition (PromQL):**

```promql
# Create requests < 150ms
slo:ingest_latency_create:ratio_rate5m =
  sum(rate(http_server_duration_seconds_bucket{route="/v2/jobs", method="POST", le="0.15"}[5m]))
  /
  sum(rate(http_server_duration_seconds_count{route="/v2/jobs", method="POST"}[5m]))

# Complete requests < 300ms
slo:ingest_latency_complete:ratio_rate5m =
  sum(rate(http_server_duration_seconds_bucket{route=~"/v2/jobs/.*/complete", method="POST", le="0.3"}[5m]))
  /
  sum(rate(http_server_duration_seconds_count{route=~"/v2/jobs/.*/complete", method="POST"}[5m]))
```

**Target:** 95%

**Window:** 30 days (rolling)

**Error Budget:** 5% = ~36 hours/month

**Burn-Rate Alert Thresholds:**

| Severity | Burn Rate | Long Window | Short Window |
|----------|-----------|-------------|--------------|
| page     | 14.4x     | 1h          | 5m           |
| ticket   | 3x        | 6h          | 30m          |

---

## SLO-3: Job Timeliness

**Description:** The proportion of jobs with size <= 10 MiB that reach a terminal state within 120 seconds. QUARANTINED jobs are excluded from the population. DEAD_LETTERED jobs count as bad events.

**SLI Definition (PromQL):**

```promql
slo:job_timeliness:ratio_rate5m =
  (
    sum(rate(job_e2e_duration_seconds_bucket{size_bucket="<=10MiB", outcome="completed", le="120"}[5m]))
  )
  /
  (
    sum(rate(job_e2e_duration_seconds_count{size_bucket="<=10MiB", outcome=~"completed|dead_lettered"}[5m]))
  )
```

**Target:** 99%

**Window:** 30 days (rolling)

**Error Budget:** 1% = ~7.2 hours/month

**Burn-Rate Alert Thresholds:**

| Severity | Burn Rate | Long Window | Short Window |
|----------|-----------|-------------|--------------|
| page     | 14.4x     | 1h          | 5m           |
| page     | 6x        | 6h          | 30m          |
| ticket   | 1x        | 3d          | 6h           |

---

## SLO-4: Pipeline Freshness

**Description:** The proportion of minutes where the oldest message in the processing queue is younger than 300 seconds.

**SLI Definition (PromQL):**

```promql
slo:pipeline_freshness:ratio_rate5m =
  avg_over_time(
    (sqs_approximate_age_of_oldest_message_seconds < bool 300)[5m:]
  )
```

**Target:** 99%

**Window:** 30 days (rolling)

**Error Budget:** 1% = ~7.2 hours/month

**Burn-Rate Alert Thresholds:**

| Severity | Burn Rate | Long Window | Short Window |
|----------|-----------|-------------|--------------|
| page     | 14.4x     | 1h          | 5m           |
| page     | 6x        | 6h          | 30m          |
| ticket   | 1x        | 3d          | 6h           |
