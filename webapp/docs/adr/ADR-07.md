# ADR-07: Foundation/Session Stack Split

## Status

Accepted

## Context

The platform's Terraform infrastructure spans resources with fundamentally different lifecycles. Networking components (VPC, subnets, NAT gateways, transit gateway attachments), DNS zones, ACM certificates, and shared IAM roles change infrequently and are expensive to recreate. Compute resources (EKS node groups, Auto Scaling groups, RDS instances, ElastiCache clusters) are updated regularly during deployments and may need to be destroyed and recreated for cost optimization during non-business hours or for blue-green infrastructure rotation.

Managing all resources in a single Terraform state file creates several problems: blast radius of a single misconfigured apply affects everything, state locking blocks all changes during any operation, and destroy operations (such as the nightly session teardown) risk accidentally removing foundational networking.

## Decision

We split the infrastructure into three Terraform stacks with separate state files:

**Bootstrap** (applied once, rarely changed): S3 backend bucket, DynamoDB lock table, OIDC provider for GitHub Actions, and the Terraform execution role. This stack bootstraps Terraform itself and has no dependencies.

**Foundation** (applied on infrastructure PRs): VPC with public, private, and database subnets across three AZs; internet gateway; NAT gateways; route tables; VPC endpoints for S3, ECR, and STS; Route 53 hosted zone; ACM certificates; KMS keys; shared security groups; and the EKS control plane. Outputs are published to SSM Parameter Store for consumption by downstream stacks.

**Session** (applied on every deployment, destroyed nightly): EKS managed node groups, application Kubernetes manifests, RDS instance, ElastiCache cluster, ALB and target groups, and Auto Scaling policies. This stack reads foundation outputs from SSM Parameter Store via `data` sources.

The nightly session-reaper workflow (see `.github/workflows/session-reaper.yml`) destroys only the session stack, keeping the foundation intact and ready for next-day redeployment.

## Consequences

- **Positive**: Blast radius is contained. A bad session apply cannot affect VPC or DNS infrastructure.
- **Positive**: The nightly destroy-and-recreate cycle reduces costs for non-production environments without risking foundational resources.
- **Positive**: State locking contention is reduced since foundation and session stacks lock independently.
- **Negative**: Cross-stack data flow requires a contract (SSM parameters), adding an integration point that must be documented and versioned.
- **Negative**: Three `terraform apply` commands instead of one increases CI pipeline duration, though they can run in sequence with dependency ordering.
