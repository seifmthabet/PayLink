# 0023. Dedicated notifications-worker, wait-queue retries, error classification, and idempotency

- Status: Accepted
- Date: 2026-12-18
- Issue: #72 (Retry SMS 3 times then `UNDELIVERED`; extract `notifications-worker`)

## Context

FR-23 requires failed SMS notifications to be retried three times and then
marked undelivered. Before #72, notification delivery ran inside `apps/api`:
`PaymentNotificationConsumer` subscribed to `notification.payment`,
`PaymentNotificationService` counted three total attempts (initial + two
retries), every failure was retried through the generic transport
`x-retry-count` path, `NotificationDeliveryResult.failed` had no retryability
signal, and there was no worker process or worker health endpoint. Payment and
wallet state are committed before notifications run, so the extraction must
prove notification failures cannot affect payment state.

The approved plan decisions are:

1. One initial attempt plus three retries equals four total attempts.
2. Retry delays default to `60000,300000,900000` ms per stage.
3. Failed delivery results carry `retryable: boolean`; permanent failures skip
   wait queues and become `undelivered` immediately.
4. Shared notification, messaging, and database code moves to workspace
   packages so the worker never imports `apps/api`.
5. Existing notification tables, statuses, and the `notification.payment` -> `#`
   binding stay unchanged; no database migration is required.
6. Notification rows and attempts are the idempotency authority; the worker
   does not use `messaging.processed_messages`.
7. At-least-once delivery is preserved with stable per-attempt idempotency
   metadata; exactly-once SMS delivery is not claimed.

## Decision

### 1. Application and package boundaries

- `apps/notifications-worker` is a separate NestJS application with its own
  entry point, config validation, health controller, Dockerfile, and Compose
  service. It consumes `notification.payment` as consumer
  `notifications-worker` and is the only consumer of that queue.
- `apps/api` no longer registers `PaymentNotificationConsumer`; its
  `NotificationsModule` remains a thin compatibility wiring for repository and
  stub-channel exports. API files under `src/database`, `src/messaging`, and
  `src/modules/notifications` re-export shared package implementations so
  Drizzle schema discovery (`./src/modules/*/infrastructure/**/*.schema.ts`) and
  existing imports stay valid.
- Shared runtime code lives in:
  - `@repo/notifications`: domain types, templates, delivery/retry policy,
    channel ports, stub adapters, Drizzle schema/repository, options.
  - `@repo/messaging`: RabbitMQ client, topology, consumer runtime, envelope
    validation, wait-queue publisher, config parsing, in-memory fallbacks.
  - `@repo/database`: PostgreSQL connection, module, health, and config.
- The worker imports only workspace packages and shared packages. It has no
  dependency on API modules, payments, billers, wallets, audit, or outbox
  writers and writes only `notifications.notifications` and
  `notifications.notification_attempts`.

### 2. Attempt counting and retry headers

- `notifications.attempts` starts at `0` when a row is created. Each completed
  delivery attempt appends one row to `notification_attempts` with a 1-based
  `attempt_number` and increments `attempts` atomically under a row lock.
- Attempts are: initial = 1, retry 1 = 2, retry 2 = 3, retry 3 = 4. The maximum
  total attempts is `1 + NOTIFICATIONS_MAX_RETRIES` (default 4). A fifth attempt
  is never performed.
- Retry messages carry `x-notification-retry-count` (0-based stage):
  - absent, blank, or `0`: initial delivery;
  - `1`, `2`, `3`: retry stages 1, 2, 3.
  Values must be integers in `[0, maxRetries]`; malformed or out-of-range
  headers are rejected and routed to `notification.payment.dlq` without calling
  a provider. `x-retry-count` remains exclusive to generic transport retries and
  is not used for SMS attempt counting.
- The worker also records `x-notification-attempt = stage + 1` for diagnostics
  but never trusts it over database state.

### 3. RabbitMQ wait-queue topology

- Durable stage wait queues are named
  `notification.payment.wait.<stage>.<delayMs>`. With defaults these are
  `notification.payment.wait.1.60000`, `.wait.2.300000`, and `.wait.3.900000`.
- Each queue declares `x-message-ttl: <delayMs>`,
  `x-dead-letter-exchange: ''`, and
  `x-dead-letter-routing-key: notification.payment`. Expired messages return to
  the main queue through the default exchange; no plugin exchange is needed.
- On retryable failure before exhaustion, the worker commits the failed attempt
  as `failed`, publishes the original envelope with persistent delivery,
  preserved properties/headers, and updated retry headers to the current stage
  wait queue using publisher confirms, and ACKs the original message only after
  the confirm. On exhaustion or permanent failure it commits `undelivered` and
  ACKs without publishing any wait-queue message.
- Publish failures do not ACK the original message. Redelivery reconciles the
  persisted attempt state and schedules the missing stage without calling the
  provider again. Duplicate wait messages are safe because the next delivery
  re-checks persisted attempts before sending. Generic transport retries remain
  bounded by `RABBITMQ_CONSUMER_*` and apply only to infrastructure errors.
- The main queue stays bound to `paylink.events` with `#`; malformed envelopes,
  invalid payloads, and invalid retry headers route to
  `notification.payment.dlq` via `paylink.dlx` with `requeue=false`.

### 4. Failure classification and status lifecycle

- The failed variant of `NotificationDeliveryResult` carries
  `retryable: boolean`. Retryable failures persist `failed` and schedule the
  next stage (or become `undelivered` at attempt 4). Permanent failures persist
  `undelivered` immediately and never enter a wait queue.
- Thrown channel exceptions are normalized to a safe retryable failure
  (`NOTIFICATION_CHANNEL_EXCEPTION`). Provider failures without a retryability
  classification default to `retryable: false` (fail closed to `undelivered`).
- Error codes are normalized/bounded (`varchar(64)`) and error messages are
  sanitized and bounded; raw provider payloads, phone data, credentials, and
  stack traces are not persisted or logged.
- Statuses stay `pending | failed | sent | undelivered`; `sent` is the delivered
  terminal state and `undelivered` is the failed terminal state. No
  `processing` status is introduced because the row lock serializes in-flight
  processing and redelivery reconstructs intent from persisted state.
- `StubSmsChannelAdapter` keeps `NOTIFICATIONS_SMS_ALWAYS_FAIL` and adds
  `NOTIFICATIONS_SMS_FAILURE_MODE=retryable|permanent` (default `retryable`).
  Retryable failures use `SMS_STUB_ALWAYS_FAIL`; permanent failures use
  `SMS_INVALID_RECIPIENT`.

### 5. Idempotency, concurrency, and crash recovery

- Notification identity is `(message_id, channel)` via the existing partial
  unique index; attempts are unique on `(notification_id, attempt_number)`.
- `DrizzleNotificationRepository.processLockedNotification` locks the row with
  `SELECT ... FOR UPDATE`, evaluates terminal/attempt state, holds the lock
  across the provider call and attempt persistence, then appends the attempt and
  updates status/attempts/timestamps atomically. `recordAttempt` independently
  rejects terminal notifications and out-of-sequence attempt numbers.
- Terminal `sent`/`undelivered` rows are never overwritten. Duplicate messages
  after success or exhaustion are ACKed with no provider call and no state
  change. Concurrent deliveries of the same notification are serialized.
- The worker deliberately does not use `messaging.processed_messages`: a
  retry reuses the same `messageId`, so a consumer-level processed marker would
  incorrectly skip retries, and a dedup row must not be the delivery authority.
- Each provider request carries metadata `{ notificationId, attemptNumber,
  idempotencyKey: `${notificationId}:${attemptNumber}` }`. This gives a future
  provider a stable per-attempt key, but the current stub has no provider-side
  deduplication. If the provider accepts a message and the worker crashes
  before committing `sent`, redelivery sends again: the system is at-least-once,
  not exactly-once.

### 6. Payment-state isolation, health, and configuration

- The worker is configured through environment variables:
  `DATABASE_URL` and `RABBITMQ_URL` are required; `NOTIFICATIONS_WORKER_PORT`
  (3001), `NOTIFICATIONS_PREFETCH` (5), `NOTIFICATIONS_MAX_RETRIES` (3), and
  exactly that many positive `NOTIFICATIONS_RETRY_DELAYS_MS` values
  (`60000,300000,900000`) are validated at startup. Invalid configuration fails
  fast.
- The worker exposes `GET /health` on its internal port reporting PostgreSQL
  and RabbitMQ checks (`200`/`503`). Compose uses service hostnames `db` and
  `rabbitmq`, waits for healthy `db`/`rabbitmq` and completed `migrate`, and
  healthchecks the worker internally without publishing a host port.
- The consumer retries startup subscription with bounded delay and resubscribes
  when its channel closes, so broker reconnects recover automatically.
- Payment isolation is proven by real PostgreSQL/RabbitMQ e2e tests: after a
  completed ElectroCo payment and four failed SMS attempts, the payment remains
  `COMPLETED` and payment history, wallet balances/holds/ledger entries, audit
  rows, outbox rows, and mock biller request counts are unchanged; only
  notification rows and attempts change.

## Consequences

- `apps/api` no longer delivers notifications and cannot block on or be
  destabilized by notification failures; `api` and `notifications-worker` scale
  and deploy independently.
- The notification schema remains unchanged; latest errors are read from
  `notification_attempts`. Optional denormalized failure columns or a
  `processing` lease state would require a future migration and ADR.
- Holding a row lock across the provider call gives simple duplicate protection
  for the stub/current workload; a slow real provider may motivate a lease or
  processing-token design later.
- Changing retry delays creates new queue names because delay values are part of
  the queue name (avoiding immutable-argument conflicts); old wait queues should
  be drained/removed operationally when reconfiguring.
- Duplicate SMS after a crash between provider acceptance and DB commit remains
  possible under at-least-once semantics until a real provider supports
  idempotency keys.
- Verification lives in `@repo/notifications` unit tests, worker unit tests,
  real PostgreSQL/RabbitMQ worker e2e tests, API repository e2e tests, and the
  real API payment isolation e2e test; `docs/design` diagrams describe the
  worker pipeline, retry flow, and Compose topology.
