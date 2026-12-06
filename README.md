# Cloud Platform — Async Document & Media Ingestion

Cloud-native async document and media ingestion platform built on AWS (primary) with GCP pilot-light DR.

## Repository Structure

```
├── terraform/
│   ├── tf-aws-infra/     # AWS infrastructure (bootstrap / foundation / session stacks)
│   └── tf-gcp-infra/     # GCP pilot-light DR infrastructure
├── webapp/               # Node.js/Express backend API + workers
│   ├── routes/           # Express route handlers (uploads, jobs, compliance, admin, DR)
│   ├── models/           # Sequelize models (17 tables)
│   ├── services/         # Business logic (state machine, outbox, audit, blob store, circuit breaker)
│   ├── middleware/       # Auth, idempotency, admission control, tenant isolation, read-only guard
│   ├── workers/          # Outbox relay, reconciler, lease sweeper, stage processors, audit anchor
│   ├── tracing/          # OpenTelemetry distributed tracing
│   ├── metrics/          # Prometheus metrics instrumentation
│   ├── harness/          # Synthetic load testing (k6, corpus generator)
│   ├── openapi/          # OpenAPI v2.0.0 specification
│   ├── docs/             # ADRs, SLOs, architecture, capacity model, incident reports
│   └── docker/           # ClamAV sidecar image
└── platform-gitops/      # Argo CD GitOps manifests
    ├── apps/             # App-of-apps (platform services, webapp, workers)
    ├── charts/           # Helm charts (webapp, workers, monitoring)
    └── kyverno-policies/ # Image verification and security policies
```

## Key Components

- **Ingestion API**: Presigned multipart uploads with idempotency keys and tenant isolation
- **Job Pipeline**: 6-stage DAG (validate → scan → extract → thumbnail/redact → finalize) with transactional outbox and event backbone (SNS/SQS)
- **Worker Fleet**: KEDA-scaled workers on Karpenter spot nodes with ClamAV malware scanning
- **Failure Containment**: Circuit breakers, bulkheads, exponential backoff, DLQ redrive, admission control
- **Compliance**: S3 Object Lock, legal holds, append-only audit chain with hash verification, tenant isolation
- **Observability**: OpenTelemetry tracing, Prometheus metrics, SLO burn-rate alerting, Grafana dashboards
- **DR**: GCP pilot-light with Route 53 failover, GCS/Pub/Sub adapters, automated failover/failback workflows

## Getting Started

### Prerequisites

- Node.js 20+, MySQL 8.0+, AWS CLI, Terraform 1.5+
- Docker (for container builds)

### Local Development

```bash
cd webapp
cp .env.example .env   # configure DB and S3 credentials
npm install
npm start              # starts on port 8081
npm test               # runs integration tests
```

### Infrastructure

```bash
cd terraform/tf-aws-infra/bootstrap
terraform init && terraform apply

cd ../foundation
terraform init && terraform apply

cd ../session
terraform init && terraform apply
```
