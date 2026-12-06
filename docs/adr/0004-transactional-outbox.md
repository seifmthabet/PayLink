# 0004. Transactional outbox for domain events

- Status: Accepted
- Date: 2026-12-06

## Context

Domain modules persist business state changes in PostgreSQL and publish events
through `@repo/contracts`' `EventPublisher` (`RabbitMqEventPublisher` when
`RABBITMQ_URL` is set). Publishing directly to RabbitMQ after a database commit
has two failure modes:

- If the database commits and the process crashes or RabbitMQ is unreachable
  before publish succeeds, the event is lost permanently.
- If the publish happens before commit and the transaction rolls back, consumers
  receive an event for state that never existed.

At the same time, PayLink's hexagonal module rules (`test/architecture-boundaries.spec.ts`)
keep every Drizzle schema under `src/modules/<feature>/infrastructure/*.schema.ts`
and keep `application/` ports free of `src/database` or ORM imports.

## Decision

Introduce a technical module `src/modules/outbox` owning the
`messaging.outbox_messages` PostgreSQL table and a polling relay:

- **Schema and placement**: `outbox.schema.ts` lives under
  `src/modules/outbox/infrastructure/` so `drizzle.config.ts`'s glob
  (`./src/modules/*/infrastructure/**/*.schema.ts`) discovers it without changing
  migration discovery rules. It creates the `messaging` PostgreSQL schema and
  `outbox_messages` table with a partial index on `(published_at, available_at)
  WHERE published_at IS NULL`.
- **Transactional write port**: `OutboxWriter` (`OUTBOX_WRITER`) exposes
  `enqueue(envelope, tx)` where `tx: OutboxTransaction` is an opaque handle so
  `outbox/application/` stays free of Drizzle or database imports. Producers pass
  their active transaction inside the business transaction; `DrizzleOutboxStore`
  validates the executor and inserts with `ON CONFLICT (message_id) DO NOTHING`.
- **Relay and lease locking**: `OutboxRelay` runs on `OnApplicationBootstrap`
  only when `MESSAGING_HEALTH.isEnabled()` is true (in-memory/no-RabbitMQ mode
  skips polling). Each sweep claims a batch via `UPDATE ... WHERE id IN (SELECT
  ... FOR UPDATE SKIP LOCKED)`, advancing `available_at` by `leaseMs` and
  incrementing `attempts`.
- **Delivery and retries**: For each claimed row, the relay publishes through
  the shared `EVENT_PUBLISHER` (which uses RabbitMQ publisher confirms) and sets
  `published_at`. Failed publishes record `last_error` and schedule the next
  attempt using exponential backoff capped at `maxRetryDelayMs`.
- **Idempotency**: `message_id` is unique in `messaging.outbox_messages` and is
  forwarded as the AMQP `messageId` on publish. Because at-least-once delivery
  can republish a message if a worker crashes after publish and before
  `markPublished`, downstream consumers must deduplicate on `messageId`.

## Consequences

- Committed business transactions reliably publish events even across broker
  outages, and rolled-back transactions never enqueue or publish events.
- Multiple API instances can run `OutboxRelay` concurrently without duplicate
  claims thanks to `FOR UPDATE SKIP LOCKED`.
- `OutboxRelay` awaits any in-flight sweep during `OnApplicationShutdown` so
  database and broker connections are not closed mid-batch.
- Relay tuning (`MESSAGING_OUTBOX_BATCH_SIZE`, `MESSAGING_OUTBOX_POLL_MS`,
  `MESSAGING_OUTBOX_LEASE_MS`, `MESSAGING_OUTBOX_RETRY_MS`,
  `MESSAGING_OUTBOX_MAX_RETRY_MS`) is optional and defaults to safe values.
