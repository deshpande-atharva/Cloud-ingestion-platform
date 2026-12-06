# ADR-03: Multi-Cloud Active-Passive DR (AWS Primary, GCP Pilot Light)

## Status

Accepted

## Context

Business continuity requirements mandate a Recovery Time Objective (RTO) of four hours and a Recovery Point Objective (RPO) of one hour for the platform. A single-region AWS deployment cannot meet these requirements against a full regional outage. A multi-region AWS strategy addresses region failures but not provider-level incidents (IAM compromise, control plane outage). Regulatory stakeholders have requested evidence of cloud-provider independence for critical workloads.

We evaluated multi-region AWS, multi-cloud active-active, and multi-cloud active-passive. Active-active multi-cloud doubles operational complexity and cost. Multi-region AWS does not address provider-level risk.

## Decision

We adopt an active-passive multi-cloud strategy with AWS as the primary provider and GCP as the disaster recovery target in pilot-light mode.

**Primary (AWS)**: All production traffic runs on AWS. Data replication to GCP occurs continuously: RDS snapshots are exported to S3, then replicated to GCS via a cross-cloud transfer job. S3 objects are replicated to GCS using Storage Transfer Service on a one-hour schedule.

**Pilot light (GCP)**: Core infrastructure is pre-provisioned but scaled to zero or minimum: GKE cluster with node pools at zero nodes, Cloud SQL instance in stopped state, Cloud DNS zones with health-checked failover records. Terraform workspaces for GCP are validated in CI but not applied during normal operations.

**Failover procedure**: A documented runbook triggers GCP scale-up. DNS TTL is set to 60 seconds. The GKE cluster scales its node pool, Cloud SQL starts and restores from the latest GCS backup, and container images are pulled from Artifact Registry (synced from ECR daily).

## Consequences

- **Positive**: Meets RTO/RPO requirements while keeping steady-state cost low (pilot-light resources are minimal).
- **Positive**: Demonstrates provider independence for compliance and audit requirements.
- **Negative**: GCP Terraform modules must be maintained and validated even though they are not used in normal operations, adding CI time and engineering effort.
- **Negative**: Failover is not instantaneous; the four-hour RTO budget accounts for manual decision-making and scale-up time.
