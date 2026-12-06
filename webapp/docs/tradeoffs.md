# Tradeoff Analysis

## Decisions at 10x Scale (100 jobs/s)

### What Changes

**More Karpenter nodes.** At 100 jobs/s the scan stage alone requires 215
worker pods across 54 nodes. Karpenter handles this automatically, but
cold-start latency (~90 seconds for a new spot instance) means we need a warm
pool of at least 10 pre-provisioned nodes to absorb burst arrivals. The
consolidation policy must be tuned carefully -- consolidateAfter should be
60 seconds (not 30) to avoid thrashing during periodic load spikes.

**Larger RDS instance.** The connection requirement grows from ~121 to ~741.
A db.r6g.xlarge (max ~1,000 connections) replaces the current db.r6g.large.
Alternatively, RDS Proxy can multiplex connections at the cost of ~1 ms
additional latency per query. At this scale, RDS Proxy is the preferred
approach because it decouples pod count from connection count.

**FIFO queues are not needed.** Standard SQS queues support virtually
unlimited throughput. FIFO queues cap at 3,000 messages/second per queue
and add per-message deduplication overhead. Since our workers are idempotent
and ordering is not required (each job progresses independently), standard
queues remain the correct choice.

**ClamAV becomes the bottleneck.** At 100 jobs/s, the scan stage dominates
both compute and latency. Options include: (a) a dedicated ClamAV cluster
with shared signature cache, (b) a managed scanning service (e.g., Amazon
GuardDuty for S3), or (c) tiered scanning where only files above a risk
threshold receive full ClamAV scans.

### What Stays the Same

- Transactional outbox pattern (still needed for consistency)
- Tenant isolation model (row-level filtering is O(1))
- S3 key structure (prefix-partitioned by tenant)
- Idempotency and RFC 9457 error format

## Decisions at 100x Scale (1,000 jobs/s)

### What Changes

**Sharded database.** A single RDS instance cannot handle 7,400+ connections
or the write throughput of 1,000 job state transitions per second. Options:
- Shard by tenant_id (hash-based) across 4-8 Aurora clusters
- Use DynamoDB for the jobs table (single-digit ms writes at any scale) while
  keeping RDS for compliance/audit data
- Vitess or CockroachDB for transparent sharding with MySQL compatibility

**Dedicated compute per tenant.** At 1,000 jobs/s, a single noisy tenant
can degrade the platform for all others. Dedicated EKS node groups per
high-volume tenant provide isolation. Karpenter provisioners can be
tenant-scoped with priority classes.

**CDN for artifact delivery.** At this scale, presigned S3 URLs create
significant egress cost and S3 request charges. CloudFront with OAC (Origin
Access Control) reduces both by caching frequently accessed artifacts at
edge locations.

**Event streaming replaces SQS.** At 1,000 events/second across 5 stages,
SQS polling becomes expensive ($0.40/million requests). Amazon Kinesis Data
Streams or MSK (Kafka) provides ordered, replayable event streams with lower
per-message cost at high volume.

**Multi-region active-active.** A single primary region cannot meet 99.99%
availability SLOs. Active-active with conflict-free replicated data types
(CRDTs) or last-writer-wins for the jobs table enables both regions to
accept writes simultaneously.

## Real-Team Considerations

### On-Call Burden

- At 10 jobs/s: 1 engineer on-call covers the full stack. Incidents are rare
  (estimated 1-2 per month). Runbooks cover the top 5 failure modes.
- At 100 jobs/s: 2 engineers on-call (platform + application). Dedicated SRE
  needed for Karpenter tuning, RDS Proxy management, and capacity planning.
- At 1,000 jobs/s: 24/7 NOC with 3-tier escalation. Database team owns
  sharding. Separate on-call for each major subsystem.

### Training

- New team members need to understand: the job state machine, the outbox
  pattern, and the SQS/SNS topology before taking on-call.
- ClamAV signature updates require coordination with security team.
- DR failover requires a documented runbook and quarterly drill.

### Operational Complexity

Each scaling tier adds operational surface area. The key tradeoff is between
simplicity (fewer moving parts, easier debugging) and capability (higher
throughput, better isolation). We deliberately chose SQS over Kafka and
single-region over active-active because the current scale does not justify
the operational overhead.

## Real-Budget Considerations

### Spot vs On-Demand

| Instance Type | On-Demand | Spot (avg) | Savings | Risk               |
|--------------|-----------|------------|---------|---------------------|
| m6i.xlarge   | $0.192/hr | $0.058/hr  | 70%     | 2-min interruption  |
| m6i.2xlarge  | $0.384/hr | $0.115/hr  | 70%     | 2-min interruption  |
| r6g.xlarge   | $0.252/hr | $0.076/hr  | 70%     | Not for RDS         |

Spot instances are used for all worker nodes. The 2-minute interruption
notice is handled by Karpenter's graceful drain, which moves pods to other
nodes before termination. API nodes use a mix: 2 on-demand (baseline) plus
spot for burst capacity.

RDS does not support spot pricing. Reserved Instances provide 30-40% savings
for the 1-year term. For the current workload, a 1-year partial-upfront RI
on db.r6g.large saves approximately $680/year.

### Reserved Instances

| Resource       | On-Demand/yr | 1yr RI/yr | Savings |
|----------------|-------------|-----------|---------|
| RDS r6g.large  | $2,278      | $1,598    | $680    |
| 2x m6i.xlarge  | $3,363      | $2,186    | $1,177  |

### Storage Tiering

| Tier                    | Cost/GB/mo | Use Case                    |
|-------------------------|------------|------------------------------|
| S3 Standard             | $0.023     | Active uploads (< 30 days)   |
| S3 Intelligent-Tiering  | $0.023     | Processed artifacts          |
| S3 Glacier Instant       | $0.004     | Audit archives (> 90 days)   |
| S3 Glacier Deep Archive  | $0.00099   | Legal hold (> 1 year)        |

Lifecycle policies automatically transition objects between tiers. At
100 jobs/s, storage costs dominate compute costs within 6 months. Tiering
reduces storage costs by 60-80% for aged data.
