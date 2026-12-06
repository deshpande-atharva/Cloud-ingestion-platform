# Incident 003: Cross-Cloud Failover DNS Propagation Delay

## Summary

| Field          | Value                                     |
|----------------|-------------------------------------------|
| Severity       | SEV-1                                     |
| Duration       | 7 minutes                                 |
| Impact         | 3 minutes of partial unavailability during DR failover |
| Date           | Game Day exercise                         |
| Root cause     | Route 53 TTL set to 300 s instead of 60 s |

## Impact

When the DR failover was triggered at T+35, Route 53 updated the DNS records
to point to the GCP standby region. However, DNS resolvers worldwide had
cached the old A record with a 300-second TTL. Clients that had recently
resolved the domain continued sending requests to the now-unavailable AWS
primary endpoint for up to 5 minutes.

During this window, approximately 15% of requests failed with connection
timeouts. Clients with retry logic eventually succeeded after their DNS cache
expired and they resolved to the GCP endpoint. No data was lost because
uploads are idempotent and jobs are persisted in the database before being
queued.

## Timeline

| Time    | Event                                                       |
|---------|-------------------------------------------------------------|
| T+35:00 | DR failover triggered via GitHub Actions workflow            |
| T+35:05 | Route 53 health check detects AWS ALB as unhealthy           |
| T+35:10 | Route 53 begins returning GCP IP for new DNS queries         |
| T+35:10 | Clients with cached DNS continue hitting AWS (connection refused) |
| T+35:30 | First clients resolve GCP endpoint successfully              |
| T+37:00 | 50% of clients have switched to GCP                          |
| T+38:00 | 85% of clients on GCP; AWS cache entries expiring            |
| T+40:00 | 100% of traffic on GCP; Route 53 fully propagated            |
| T+42:00 | GCP region confirmed healthy; failover complete              |

## Root Cause

The Route 53 failover record set had a TTL of 300 seconds (5 minutes). This
value was inherited from the initial infrastructure setup and was never
reduced for the failover record. DNS resolvers cached the old IP address for
up to 5 minutes, causing clients to continue connecting to the failed AWS
primary.

Additionally, some corporate DNS resolvers do not respect TTL values below
their own minimum (typically 60-300 seconds), which extended the propagation
window beyond even the configured TTL.

## What Worked

- **Route 53 health checks**: Correctly detected the ALB as unhealthy within
  10 seconds and triggered the failover routing change.
- **GCP standby readiness**: The GCP region was warm and accepted traffic
  immediately upon DNS resolution.
- **Idempotent uploads**: Clients that retried upload requests after DNS
  propagation did not create duplicate uploads thanks to the Idempotency-Key
  header.
- **Database replication**: RDS cross-region read replica was promoted
  successfully with less than 2 seconds of replication lag.

## What Did Not Work

- TTL was 300 seconds instead of the intended 60 seconds.
- No client-side failover mechanism (e.g., dual-endpoint SDK configuration).
- Monitoring did not alert on DNS propagation progress.

## Action Items

| Priority | Action                                                     | Status   |
|----------|------------------------------------------------------------|----------|
| P0       | Reduce Route 53 failover TTL to 60 seconds                  | Done     |
| P1       | Add Terraform validation that failover TTL <= 60 s           | Done     |
| P1       | Implement client SDK with dual-endpoint retry (AWS + GCP)    | Planned  |
| P2       | Add DNS propagation monitoring (global probe from 5 regions) | Done     |
| P2       | Document DR failover runbook with TTL verification step      | Done     |
| P3       | Evaluate AWS Global Accelerator for IP-based failover        | Planned  |
