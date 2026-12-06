# Incident 001: Outbox Relay Crash During Burst

## Summary

| Field          | Value                                     |
|----------------|-------------------------------------------|
| Severity       | SEV-2                                     |
| Duration       | 4 minutes                                 |
| Impact         | Event delivery delayed; no data loss       |
| Date           | Game Day exercise                         |
| Root cause     | Connection pool exhaustion in relay pod    |

## Impact

During the T+05 burst of 5,000 uploads in 60 seconds, the outbox relay pod
crashed with an unhandled database connection timeout error. While the relay
was down, outbox events accumulated in the database table but were not
published to SNS. Downstream workers received no new work for approximately
4 minutes until the relay pod was automatically restarted by Kubernetes.

No jobs were lost. All events were delivered after the relay restarted because
the outbox pattern guarantees at-least-once delivery -- events remain in the
outbox table until acknowledged.

## Timeline

| Time   | Event                                                        |
|--------|--------------------------------------------------------------|
| T+05:00| Burst begins: 83 uploads/second                              |
| T+05:12| Outbox table grows to 400+ unprocessed events                |
| T+05:18| Relay pod opens 50 concurrent DB connections (pool max)       |
| T+05:22| Connection timeout errors begin; relay enters error loop      |
| T+05:25| Relay pod OOMKilled (error logging consumed memory)           |
| T+05:25| Kubernetes detects CrashLoopBackOff                          |
| T+05:45| Relay pod restarts successfully with fresh connection pool    |
| T+09:00| Outbox fully drained; all events delivered                    |

## Root Cause

The relay pod used a connection pool sized for steady-state load (10
connections). During the burst, the relay attempted to process events faster
than the pool could serve, leading to connection queue growth. When the queue
exceeded the timeout threshold, unhandled rejection errors caused the Node.js
process to crash. The subsequent error logging of 400+ failed events consumed
enough memory to trigger an OOMKill.

## What Worked

- **Transactional outbox pattern**: No events were lost because they persisted
  in the database table before the relay attempted delivery.
- **Kubernetes auto-restart**: The relay pod was restarted within 20 seconds of
  the crash, with exponential backoff preventing a tight crash loop.
- **Idempotent consumers**: Workers that received duplicate events (from relay
  retry) correctly deduplicated using the event ID.

## What Did Not Work

- Connection pool was undersized for burst traffic.
- No circuit breaker on the relay's DB connection acquisition.
- Error logging was unbounded, amplifying memory pressure.

## Action Items

| Priority | Action                                                     | Status   |
|----------|------------------------------------------------------------|----------|
| P1       | Increase relay connection pool to 25; add acquisition timeout of 5 s | Done |
| P1       | Add circuit breaker around DB connection acquisition        | Done     |
| P2       | Cap error log batch size to 10 entries per cycle            | Done     |
| P2       | Add PodDisruptionBudget for relay (minAvailable: 1)         | Done     |
| P3       | Implement relay horizontal scaling (2 replicas with leader election) | Planned |
