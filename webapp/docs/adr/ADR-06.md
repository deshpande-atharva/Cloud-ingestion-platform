# ADR-06: GitOps Delivery (Argo CD, Cosign, Kyverno)

## Status

Accepted

## Context

The platform needs a deployment model that provides auditability, rollback capability, and policy enforcement for Kubernetes workloads. The current deployment process uses CI-triggered `kubectl apply` commands, which lack drift detection, have no declarative desired-state reconciliation, and provide limited audit trails. Security requirements mandate that only verified, signed container images run in production.

We evaluated Flux CD, Argo CD, and CI-push-based deployment. Flux is capable but has a smaller ecosystem and fewer UI options. CI-push lacks continuous reconciliation and drift detection. Argo CD provides a mature GitOps engine with a web UI, SSO integration, and a large community.

## Decision

We adopt a GitOps delivery pipeline with three components:

**Argo CD** serves as the GitOps reconciliation engine. A dedicated `deploy` repository contains Kubernetes manifests organized by environment (dev, staging, prod). Argo CD ApplicationSets generate per-environment Applications from a single template. Sync policies enforce auto-sync for dev, manual sync with auto-prune for staging and prod. The Argo CD instance runs in a dedicated `argocd` namespace with RBAC mapped to our SSO groups.

**Cosign** signs container images in the CI pipeline after the build and scan stages. The signing key is stored in AWS KMS. Every image pushed to ECR carries a cosign signature and an SBOM attestation.

**Kyverno** enforces admission policies on the EKS cluster. A `ClusterPolicy` requires that all container images in non-system namespaces have a valid cosign signature from our CI signing key. Additional policies enforce resource limits, disallow privileged containers, and require standard labels.

The promotion flow: CI builds and signs the image, updates the image tag in the dev manifests via a commit, Argo CD syncs dev automatically. Promotion to staging and prod occurs via pull request to the deploy repo, reviewed by the platform team.

## Consequences

- **Positive**: Git history provides a complete audit trail of every deployment, including who approved it.
- **Positive**: Kyverno admission policies prevent unsigned or non-compliant workloads from running.
- **Positive**: Drift detection and auto-reconciliation eliminate configuration drift between Git and cluster state.
- **Negative**: Developers must commit manifest changes to trigger deployments rather than running imperative commands, which changes the workflow.
- **Negative**: Argo CD and Kyverno add operational components that must be monitored and upgraded.
