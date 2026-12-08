# 0013. Idempotent RabbitMQ Consumers and Dead-Letter Handling

- Status: Accepted
- Date: 2026-12-08

## Context

`OutboxRelay` (ADR 0004) and `RabbitMqJobScheduler` deliver domain events and jobs to RabbitMQ queues with at-least-once semantics. Consumers must handle:

- Duplicate deliveries (from outbox relay retries, broker redelivery after consumer crash, or network reconnects).
- Concurrent deliveries of the same message across consumer channels/instances.
- Malformed JSON or envelope-contract violations (`InvalidEnvelopeError`), and permanently unprocessable business errors (`UnrecoverableMessageError`, `DomainValidationError`).
- Transient downstream failures (database hiccups, external biller timeouts) without tight `requeue=true` loops.
- Channel isolation between publishing (confirm channel) and consuming (`prefetch` + manual `ack`/`nack`).

At the same time, `test/architecture-boundaries.spec.ts` keeps `src/messaging` independent of feature modules and requires all Drizzle schemas to live under `src/modules/<feature>/infrastructure/*.schema.ts`.

## Decision

1. **PostgreSQL deduplication table (`messaging.processed_messages`)**:
   - Defined in `src/modules/outbox/infrastructure/processed-messages.schema.ts` alongside `outbox.schema.ts` so `src/modules/outbox` continues to own the single `messaging` PostgreSQL schema.
   - Unique index on `(consumer_name, message_id)` so distinct consumers can process the same `messageId` independently while preventing duplicate processing within a consumer.
   - `DrizzleProcessedMessageStore` implements `ProcessedMessageStore` (`PROCESSED_MESSAGE_STORE`): opens a PostgreSQL transaction, executes `INSERT INTO messaging.processed_messages ... ON CONFLICT (consumer_name, message_id) DO NOTHING RETURNING id`, skips business work if 0 rows are returned, and runs the consumer handler inside the same transaction `tx` when claimed.
   - Any error inside the handler rolls back both the business writes and the `processed_messages` insert, preserving at-least-once recovery.

2. **Isolated consumer transport & envelope validation (`src/messaging`)**:
   - `MessagingModule` exports `MESSAGE_CONSUMER` (`RabbitMqMessageConsumer` when `RABBITMQ_URL` is configured, `InMemoryMessageConsumer` otherwise).
   - `RabbitMqClient.createConsumerChannel(prefetch)` creates a dedicated AMQP `Channel` per consumer subscription with channel-level `prefetch`, strictly separate from the publisher `ConfirmChannel`.
   - Consumers subscribe with `{ noAck: false }` and call `channel.ack(msg)` only after `ProcessedMessageStore.processOnce` commits (including for duplicate messages).
   - `parseAndValidateEnvelope` validates JSON syntax and required `Envelope` fields (`messageId`, `type`, `version`, `occurredAt`, `payload`) plus an optional consumer payload schema.

3. **No requeue loops; bounded delayed retries and DLQ routing**:
   - Malformed payloads and unrecoverable errors (`InvalidEnvelopeError`, `UnrecoverableMessageError`, `DomainValidationError`) are rejected immediately via `channel.nack(msg, false, false)`, routing to the existing `paylink.dlx` → `<queue>.dlq`.
   - Transient failures track attempts in the `x-retry-count` header and republish via publisher confirms (`sendToQueueWithConfirm`) to per-delay TTL queues (`<queue>.retry.delay.<delayMs>`, configured with `x-dead-letter-exchange: ''` and `x-dead-letter-routing-key: <queue>`) with bounded exponential backoff, then `ack` the original delivery.
   - Once `attempt >= maxRetries`, `channel.nack(msg, false, false)` routes the message to the existing `<queue>.dlq`.
   - On `OnApplicationShutdown`, `RabbitMqMessageConsumer` cancels active consumers and awaits in-flight message handlers before closing consumer channels.

## Consequences

- Business logic remains in application use cases decoupled from AMQP (`MessageHandler` receives the validated `Envelope` and opaque `transaction` handle).
- `RabbitMqEventPublisher`, `RabbitMqJobScheduler`, and `OutboxRelay` remain unchanged.
- Retry delay queues work uniformly for both `notification.payment` (bound to `paylink.events`) and `payment.requery` (bound to `paylink.jobs`) by dead-lettering through the default AMQP exchange `''` back to the source queue name.
