# Capacity and Cost Model

## Overview

This document models the capacity requirements and cost estimates for the
document processing platform at steady state (10 jobs/s) and projected 10x
scale (100 jobs/s). All estimates use Little's Law: **N = lambda x S / U**,
where N is the number of workers, lambda is the arrival rate, S is mean service
time, and U is the target utilization (0.70).

## Pipeline Stages

| Stage     | Service Time (S) | Description                              |
|-----------|-------------------|------------------------------------------|
| validate  | 0.2 s             | Schema + size checks                     |
| scan      | 1.5 s             | ClamAV virus scan                        |
| extract   | 0.8 s             | Metadata/text extraction                 |
| watermark | 0.5 s             | Overlay tenant watermark                 |
| deliver   | 0.3 s             | Copy to processed bucket + notify        |

## Per-Stage Worker Count (Little's Law)

Formula: **N = ceil(lambda x S / U)**

### 10 jobs/s (Steady State)

| Stage     | lambda | S (s) | U    | N = lambda*S/U | Workers (ceil) |
|-----------|--------|-------|------|----------------|----------------|
| validate  | 10     | 0.2   | 0.70 | 2.86           | 3              |
| scan      | 10     | 1.5   | 0.70 | 21.43          | 22             |
| extract   | 10     | 0.8   | 0.70 | 11.43          | 12             |
| watermark | 10     | 0.5   | 0.70 | 7.14           | 8              |
| deliver   | 10     | 0.3   | 0.70 | 4.29           | 5              |
| **Total** |        |       |      |                | **50**         |

### 100 jobs/s (10x Scale)

| Stage     | lambda | S (s) | U    | N = lambda*S/U | Workers (ceil) |
|-----------|--------|-------|------|----------------|----------------|
| validate  | 100    | 0.2   | 0.70 | 28.57          | 29             |
| scan      | 100    | 1.5   | 0.70 | 214.29         | 215            |
| extract   | 100    | 0.8   | 0.70 | 114.29         | 115            |
| watermark | 100    | 0.5   | 0.70 | 71.43          | 72             |
| deliver   | 100    | 0.3   | 0.70 | 42.86          | 43             |
| **Total** |        |       |      |                | **474**        |

## Karpenter Node Estimates

Assumptions:
- Worker pod: 0.5 vCPU, 512 MiB memory
- Node type: m6i.xlarge (4 vCPU, 16 GiB) fits ~7 worker pods
- Scan workers need more memory (1 GiB each for ClamAV) so ~4 per node

### 10 jobs/s

| Resource       | Count   | Node Type    | Nodes |
|----------------|---------|--------------|-------|
| validate pods  | 3       | m6i.xlarge   | 1     |
| scan pods      | 22      | m6i.xlarge   | 6     |
| extract pods   | 12      | m6i.xlarge   | 2     |
| watermark pods | 8       | m6i.xlarge   | 2     |
| deliver pods   | 5       | m6i.xlarge   | 1     |
| API + system   | 6       | m6i.xlarge   | 2     |
| **Total**      | **56**  |              | **14**|

### 100 jobs/s

| Resource       | Count   | Node Type    | Nodes |
|----------------|---------|--------------|-------|
| validate pods  | 29      | m6i.xlarge   | 5     |
| scan pods      | 215     | m6i.2xlarge  | 54    |
| extract pods   | 115     | m6i.xlarge   | 17    |
| watermark pods | 72      | m6i.xlarge   | 11    |
| deliver pods   | 43      | m6i.xlarge   | 7     |
| API + system   | 20      | m6i.xlarge   | 5     |
| **Total**      | **494** |              | **99**|

## RDS Connection Requirements

- Each worker pod uses 1 connection (via pool)
- API pods: 10 connections each
- Connection overhead: 10%

| Scale    | Worker Conns | API Conns | Overhead | Total | RDS Max |
|----------|-------------|-----------|----------|-------|---------|
| 10 j/s   | 50          | 60        | 11       | 121   | 150     |
| 100 j/s  | 474         | 200       | 67       | 741   | 1000    |

At 100 jobs/s, an `r6g.xlarge` (max ~1000 connections) is needed. Consider
RDS Proxy to multiplex connections.

## SQS / SNS / S3 Request Rates

| Service   | 10 j/s             | 100 j/s              |
|-----------|--------------------|-----------------------|
| SQS Send  | 50/s (5 stages)    | 500/s                 |
| SQS Recv  | 50/s               | 500/s                 |
| SNS Pub   | 10/s (job events)  | 100/s                 |
| S3 PUT    | 10/s               | 100/s                 |
| S3 GET    | 20/s (scan+extract)| 200/s                 |

All well within AWS service limits. SQS standard queues support virtually
unlimited throughput. If FIFO ordering is needed, limit is 3,000 msg/s per
queue (sufficient at 100 j/s).

## Cost Estimates

### Hourly Cost (Spot Pricing, us-east-1)

| Component          | 10 j/s         | 100 j/s          |
|--------------------|----------------|-------------------|
| EKS control plane  | $0.10/hr       | $0.10/hr          |
| EC2 spot nodes     | $1.68/hr (14x m6i.xl @ $0.12) | $14.85/hr (99 nodes) |
| RDS (db.r6g.large) | $0.26/hr       | $0.52/hr (xlarge) |
| S3 requests        | $0.02/hr       | $0.20/hr          |
| SQS                | $0.01/hr       | $0.10/hr          |
| SNS                | $0.005/hr      | $0.05/hr          |
| Data transfer      | $0.10/hr       | $1.00/hr          |
| **Total**          | **$2.18/hr**   | **$16.82/hr**     |

### Cost per 1,000 Jobs

| Scale   | Jobs/hr | Cost/hr  | Cost per 1k jobs |
|---------|---------|----------|-------------------|
| 10 j/s  | 36,000  | $2.18    | $0.061            |
| 100 j/s | 360,000 | $16.82   | $0.047            |

Economy of scale: 10x throughput yields ~23% lower unit cost.

## First Bottleneck Analysis

At 10x scale (100 jobs/s), the likely bottleneck order:

1. **DB connections** (741 needed; standard RDS limit ~1000). Mitigation: RDS
   Proxy, or shard by tenant.
2. **Scan stage** (215 workers, 54 nodes). ClamAV is CPU-bound. Mitigation:
   cached signatures, Graviton instances, or external scan service.
3. **Node provisioning** (99 nodes). Karpenter handles this but cold-start is
   ~90 s. Mitigation: warm pool of 10 nodes + consolidation policy.
4. **S3 partition throughput** (200 GET/s per prefix). Mitigated by
   distributing keys across tenant prefixes.

## Optimization Deltas (A13 Baseline to A18)

| Optimization               | A13           | A18             | Delta    |
|----------------------------|---------------|-----------------|----------|
| Outbox relay batching      | 1 event/tx    | 50 events/batch | -49 txns |
| Circuit breaker on ClamAV  | None          | 5-fail trip     | -crash   |
| Retry with jitter          | Fixed 1 s     | Exp backoff 2x  | -storms  |
| Karpenter consolidation    | No policy     | consolidateAfter: 30s | -15% nodes |
| Spot interruption handling | Unhandled     | Graceful drain  | -job loss|
| DLQ threshold tuning       | 3 retries     | 5 retries       | -false DLQ |
| Connection pool sharing    | Per-pod       | Shared via Proxy | -30% conns |
| SQS long-polling           | 0 s wait      | 20 s wait       | -80% API calls |
