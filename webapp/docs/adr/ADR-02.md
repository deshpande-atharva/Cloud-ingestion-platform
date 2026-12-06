# ADR-02: Event Backbone (S3 → EventBridge → Lambda → SQS; Outbox → SNS → SQS)

## Status

Accepted

## Context

The platform requires reliable asynchronous communication between services. File uploads trigger downstream processing (virus scanning, metadata extraction, thumbnail generation). Domain events from the API tier (user registration, document state changes) must fan out to multiple consumers without tight coupling. We need at-least-once delivery guarantees and the ability to replay events during incident recovery.

We considered direct service-to-service calls, a self-managed message broker (RabbitMQ, Kafka), and AWS-native eventing. Direct calls create tight coupling and cascading failures. Self-managed brokers add operational burden and require cluster management. AWS-native services provide managed scaling and native integration with our compute targets.

## Decision

We implement two event pathways:

**Object events**: S3 bucket notifications publish to Amazon EventBridge. EventBridge rules route events by bucket prefix and object suffix to Lambda consumers. For workloads requiring buffering or batch processing, Lambda pushes messages to SQS queues with dead-letter queues configured at a max receive count of three.

**Domain events**: The API tier writes domain events to a transactional outbox table in the same RDS transaction as the business data mutation. A Change Data Capture (CDC) process (Lambda polling the outbox) publishes events to SNS topics. SNS fans out to per-consumer SQS subscriptions with filter policies to reduce noise. Each SQS queue has an associated dead-letter queue.

All events conform to the CloudEvents v1.0 specification for envelope structure.

## Consequences

- **Positive**: The outbox pattern guarantees atomicity between business state and event publication, eliminating dual-write failures.
- **Positive**: SNS fan-out decouples producers from consumers. Adding a new consumer requires only a new SQS subscription.
- **Positive**: Dead-letter queues and EventBridge archiving enable event replay for recovery scenarios.
- **Negative**: The outbox polling mechanism introduces latency (seconds) compared to synchronous publishing. This is acceptable for our eventual consistency requirements.
- **Negative**: CloudEvents envelope adds a small serialization overhead and requires all teams to adopt the schema.
