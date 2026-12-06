# Incident 002: Poison File Storm Caused Queue Backup

## Summary

| Field          | Value                                     |
|----------------|-------------------------------------------|
| Severity       | SEV-2                                     |
| Duration       | 12 minutes                                |
| Impact         | Scan queue depth grew to 1,200; legitimate jobs delayed |
| Date           | Game Day exercise                         |
| Root cause     | DLQ retry threshold too low (3 retries)   |

## Impact

When 10% poison files were injected at T+08, the scan stage workers
repeatedly retried each poison file 3 times before moving it to the
dead-letter queue. With a steady load of 10 jobs/second, approximately
1 job/second was poisonous. Each poison file consumed 3 x 1.5 s = 4.5 s
of worker time across retries, effectively reducing scan throughput by ~30%.

The scan queue depth grew from 0 to 1,200 messages over the 10-minute
injection window. Legitimate jobs experienced an additional 2-minute delay
in the scan stage. The queue drained within 2 minutes after poison injection
stopped.

No jobs were lost. All poison files were eventually quarantined.

## Timeline

| Time    | Event                                                       |
|---------|-------------------------------------------------------------|
| T+08:00 | FAULT_FORCE_EXCEPTION_RATE set to 0.10                      |
| T+08:02 | First scan failures appear in worker logs                    |
| T+08:05 | Queue depth exceeds 200; SQS oldest-message-age > 30 s      |
| T+08:08 | Circuit breaker trips on ClamAV (5 consecutive failures)     |
| T+08:08 | Workers start fast-failing poison files (bypass ClamAV)      |
| T+08:10 | Queue depth peaks at 1,200                                   |
| T+08:12 | First batch of poison files reaches DLQ threshold and quarantined |
| T+10:00 | Queue depth drops below 100                                  |
| T+18:00 | FAULT_FORCE_EXCEPTION_RATE set to 0; poison injection stops  |
| T+20:00 | Queue fully drained; all poison files quarantined            |

## Root Cause

The DLQ retry threshold was set to 3 retries. This meant each poison file
occupied a worker for 3 full attempts (each including the 1.5 s ClamAV scan
time) before being moved to the dead-letter queue. With 10% of incoming jobs
being poisonous, the scan stage lost approximately 30% of its throughput to
retrying known-bad files.

The circuit breaker mitigated the ClamAV impact after T+08:08, but the queue
had already accumulated a backlog.

## What Worked

- **Circuit breaker**: After 5 consecutive ClamAV failures, the circuit
  breaker tripped and workers started fast-failing scan attempts. This
  prevented further ClamAV overload and allowed the queue to drain faster.
- **Error classifier**: Poison files were correctly classified as
  `SCAN_FAILURE` and routed to the DLQ rather than retried indefinitely.
- **Queue-based backpressure**: SQS visibility timeout prevented multiple
  workers from processing the same poison file simultaneously.

## What Did Not Work

- DLQ threshold of 3 retries was too low to quickly shed poison load.
  Each retry consumed a full service-time slot.
- No priority lane for small/known-good files during queue backup.

## Action Items

| Priority | Action                                                     | Status   |
|----------|------------------------------------------------------------|----------|
| P1       | Increase DLQ threshold from 3 to 5 retries                 | Done     |
| P1       | Add exponential backoff with jitter between retries         | Done     |
| P2       | Implement fast-fail path for files that fail validation twice | Done   |
| P2       | Add queue-depth alarm at 500 messages                       | Done     |
| P3       | Evaluate separate priority queue for small files (< 1 MiB)  | Planned  |
