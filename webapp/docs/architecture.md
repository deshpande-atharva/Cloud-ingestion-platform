# Platform Architecture

## System Diagram

```
                          Internet
                             |
                        +---------+
                        | Route53 |  (Failover routing: AWS primary / GCP standby)
                        +----+----+
                             |
                    +--------+--------+
                    |   AWS ALB (TLS)  |
                    +--------+--------+
                             |
               +-------------+-------------+
               |        Amazon EKS         |
               |  (Karpenter-managed nodes)|
               |                           |
               |  +-----+  +----------+   |
               |  | API  |  | Relay    |   |   API: Express.js serving /v2/* endpoints
               |  | pods |  | (Outbox) |   |   Relay: polls outbox table, publishes to SNS
               |  +--+---+  +----+-----+   |
               |     |           |          |
               |  +--+--------+-+-------+  |
               |  |  Workers (per stage) |  |   validate -> scan -> extract -> watermark -> deliver
               |  |  validate | scan     |  |
               |  |  extract  | watermark|  |
               |  |  deliver  |          |  |
               |  +-----------+----------+  |
               |                           |
               |  +-------------+          |
               |  | Reconciler  |          |   Detects stuck jobs, enforces timeouts
               |  +-------------+          |
               +-------------+-------------+
                             |
          +------------------+------------------+
          |                  |                  |
     +----+----+       +----+----+        +----+----+
     | Amazon  |       | Amazon  |        | Amazon  |
     |   S3    |       |   RDS   |        |   SQS   |
     | (files) |       | (MySQL) |        | (queues)|
     +---------+       +---------+        +---------+
                                               |
                                          +----+----+
                                          | Amazon  |
                                          |   SNS   |
                                          | (events)|
                                          +---------+
```

## Component Descriptions

**Route 53** -- DNS with failover routing policy. Health checks monitor the ALB
in each region. Primary region is AWS us-east-1; standby is GCP us-central1.
TTL is set to 60 seconds for fast failover.

**Application Load Balancer (ALB)** -- Terminates TLS, routes HTTP requests to
the EKS API pods. Configured with health check on `/v2/readyz`. Supports
connection draining during deployments.

**API Pods** -- Express.js application serving all REST endpoints. Stateless,
horizontally scaled via HPA. Implements tenant isolation, idempotency, and
RFC 9457 error responses.

**Outbox Relay** -- Polls the `outbox_events` table and publishes domain events
to SNS topics. Guarantees at-least-once delivery using the transactional outbox
pattern. Batches up to 50 events per cycle.

**Workers** -- One deployment per pipeline stage (validate, scan, extract,
watermark, deliver). Each worker polls its SQS queue, processes the job stage,
and advances the job state machine. Implements circuit breakers, retry with
exponential backoff, and fault injection hooks.

**Reconciler** -- Periodic job that detects stuck jobs (leased but not
completed within timeout) and transitions them back to QUEUED. Also enforces
the dead-letter threshold (5 retries before moving to DEAD_LETTERED).

**Amazon S3** -- Object storage for uploaded files (raw bucket) and processed
artifacts (processed bucket). Tenant-scoped key prefixes enforce isolation.
Object Lock and Legal Hold support compliance retention.

**Amazon RDS (MySQL)** -- Primary data store for jobs, uploads, documents,
audit events, tenants, and the outbox table. Runs in Multi-AZ configuration
with automated backups and point-in-time recovery.

**Amazon SQS** -- One queue per pipeline stage plus a dead-letter queue.
Standard queues for high throughput. Visibility timeout tuned per stage
(validate: 30 s, scan: 120 s).

**Amazon SNS** -- Fan-out for domain events (job.created, job.completed,
upload.completed). Subscribers include the SQS queues and optional webhook
endpoints.

**Karpenter** -- Kubernetes node provisioner. Automatically scales EC2 spot
instances based on pending pod demand. Consolidation policy removes
underutilized nodes after 30 seconds of low usage.

## Related ADRs

- [ADR-01](adr/ADR-01.md) -- Database selection and schema design
- [ADR-02](adr/ADR-02.md) -- Authentication and tenant isolation
- [ADR-03](adr/ADR-03.md) -- Multipart upload protocol
- [ADR-04](adr/ADR-04.md) -- Job state machine and pipeline stages
- [ADR-05](adr/ADR-05.md) -- Transactional outbox pattern
- [ADR-06](adr/ADR-06.md) -- Observability stack (StatsD, Pino, tracing)
- [ADR-07](adr/ADR-07.md) -- Dead-letter queue and redrive strategy
