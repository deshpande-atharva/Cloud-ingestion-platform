# ADR-01: Hybrid Compute (EKS + Lambda for Event Glue)

## Status

Accepted

## Context

The platform needs a compute model that balances long-running API workloads with short-lived, event-driven processing. The core REST API serves sustained traffic at predictable volumes, making containers on Kubernetes a natural fit. However, the system also processes asynchronous events such as S3 upload notifications, EventBridge rules, and SQS queue consumers. Running dedicated containers for these sporadic, bursty tasks wastes resources during idle periods and complicates scaling.

We evaluated three approaches: running everything on EKS (including event consumers as long-running pods), running everything on Lambda, and a hybrid model. Pure EKS means over-provisioning for event workloads. Pure Lambda introduces cold-start penalties for the API tier and complicates connection pooling to RDS.

## Decision

We adopt a hybrid compute architecture. Amazon EKS hosts the primary API workload using Karpenter for node provisioning and horizontal pod autoscaling for the application tier. AWS Lambda handles all event-driven glue logic: S3 event processing, EventBridge rule targets, SQS consumers, and scheduled tasks. Lambda functions are packaged as container images stored in ECR to share the same build toolchain as the EKS workloads.

The boundary is clear: if a workload serves synchronous HTTP traffic or requires persistent connections (database, WebSocket), it runs on EKS. If it reacts to an event and completes in under fifteen minutes with no persistent connection requirement, it runs on Lambda.

## Consequences

- **Positive**: Right-sized compute for each workload type reduces cost and operational burden. Lambda event consumers scale to zero during off-hours. EKS pods maintain warm database connection pools.
- **Positive**: Shared container image format for both targets keeps the CI pipeline unified.
- **Negative**: Two deployment targets increase operational surface area. Teams must understand both Kubernetes manifests and Lambda configuration.
- **Negative**: Observability must span both compute platforms, requiring unified logging and tracing through X-Ray or OpenTelemetry.
