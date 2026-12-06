# Master Results Summary

**Seed:** pending game-day run
**Commit SHA:** pending game-day run
**Run ID:** pending game-day run

## Metric Table

| Metric | Target | Achieved (Median) | Min | Max | Assignment | Evidence |
|--------|--------|--------------------|-----|-----|------------|----------|
| Health check response time | < 100 ms | pending game-day run | pending | pending | A09 | /healthz p50 |
| Upload initiation latency | < 500 ms | pending game-day run | pending | pending | A10 | POST /v2/uploads p50 |
| Upload completion latency | < 2 s | pending game-day run | pending | pending | A10 | POST /v2/uploads/:id/complete p50 |
| Job creation latency | < 200 ms | pending game-day run | pending | pending | A11 | Measured inside upload complete |
| SLO-1: p99 upload-to-done | < 60 s | pending game-day run | pending | pending | A11 | End-to-end pipeline |
| Scan stage duration | < 5 s | pending game-day run | pending | pending | A12 | ClamAV scan stage |
| Worker throughput (steady) | 10 jobs/s | pending game-day run | pending | pending | A12 | k6 steady-state |
| Outbox relay batch size | 50 events | pending game-day run | pending | pending | A13 | Relay metrics |
| Circuit breaker trip time | < 5 failures | pending game-day run | pending | pending | A13 | Circuit breaker logs |
| DLQ rate (poison files) | 100% isolated | pending game-day run | pending | pending | A14 | QUARANTINED count |
| Redrive success rate | > 95% | pending game-day run | pending | pending | A14 | Batch redrive operation |
| Audit chain integrity | 100% valid | pending game-day run | pending | pending | A15 | /v2/audit-events/verify |
| Retention policy enforcement | 100% | pending game-day run | pending | pending | A15 | Document deletion blocked |
| Cross-tenant data exposure | 0 events | pending game-day run | pending | pending | A15 | Isolation check |
| Canary abort weight | <= 10% | pending game-day run | pending | pending | A16 | Argo Rollouts status |
| RDS reboot recovery time | < 5 min | pending game-day run | pending | pending | A16 | RDS available timestamp |
| DR failover time | < 5 min | pending game-day run | pending | pending | A17 | Route 53 propagation |
| SLO-3: monthly availability | >= 99.9% | pending game-day run | pending | pending | A17 | Uptime calculation |
| Conservation invariant | jobs_in = jobs_terminal | pending game-day run | pending | pending | A18 | conservation.json |
| Zero duplicates | 0 | pending game-day run | pending | pending | A18 | Idempotency audit |
| Zero illegal transitions | 0 | pending game-day run | pending | pending | A18 | State machine audit |
| Cost per 1,000 jobs | < $0.10 | pending game-day run | pending | pending | A18 | platform-summary |
| Burst handling (5000 in 60 s) | 0 data loss | pending game-day run | pending | pending | A18 | Burst k6 results |
| Spot interruption recovery | < 2 min | pending game-day run | pending | pending | A18 | FIS experiment |

## Notes

- All "pending game-day run" values will be populated after executing the
  game-day workflow (game-day.yml) with the final production seed.
- Evidence files are stored in results/A18/{run-id}/ as JSON artifacts.
- The conservation invariant allows an RPO window of up to 5 unaccounted jobs
  (in-flight at drain time).
