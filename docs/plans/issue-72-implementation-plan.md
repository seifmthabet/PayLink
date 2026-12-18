# Issue #72 — Retry SMS 3 times then UNDELIVERED; extract notifications-worker: implementation plan

- **Status:** Planning only. No implementation is authorized until the user approves this plan.
- **Baseline:** `main` at `0396667` (includes #183 asynchronous SMS/push notifications and #184 payment refusal handling).
- **Scope:** Extract notification delivery from `apps/api` into a dedicated `apps/notifications-worker` application. The worker consumes payment notification events from RabbitMQ, sends SMS through the existing SMS channel port and stub adapter, retries retryable failures with RabbitMQ wait queues, marks exhausted or permanently failed notifications `undelivered`, and never modifies payment or wallet state.
- **Evidence labels:**
  - **[Verified]** observed directly in the repository at this baseline.
  - **[Proposed]** design choice for #72, not implemented.
  - **[Assumption]** needs product/architecture confirmation before code.
  - **[Gap]** current behavior does not satisfy an Issue #72 requirement.

---

## 1. Issue understanding

### 1.1 Acceptance criteria translated into verifiable outcomes

| # | Issue requirement | Verifiable outcome |
|---|---|---|
| 1 | A payment reaches `COMPLETED` | `BillerOutcomeHandler` saves the payment as `COMPLETED` and writes the `payment.completed` outbox event in the same transaction. |
| 2 | The outbox produces an SMS notification message | `OutboxRelay` publishes the committed `payment.completed` envelope to `paylink.events`; `notification.payment` receives it. No second publishing pipeline is added. |
| 3 | `notifications-worker` consumes the message | A separate process/container subscribes to `notification.payment` and handles the validated envelope. The API no longer consumes this queue. |
| 4 | The worker attempts SMS delivery | The worker renders the existing `PAYMENT_COMPLETED_SMS` template and calls `SmsNotificationChannel.send` (`StubSmsChannelAdapter` locally/tests). |
| 5 | Retryable failure routes through a wait queue | The failed attempt is persisted, a retry message is published with publisher confirms to the retry stage wait queue, and only then is the original message ACKed. |
| 6 | The message is retried 3 times | Attempt 1 is the initial attempt. Retry 1 is attempt 2, retry 2 is attempt 3, retry 3 is attempt 4. The worker performs no fifth attempt. |
| 7 | Exhausted retries mark the notification `UNDELIVERED` | The `notifications.notifications` row is `undelivered`; the attempts table has four `failed` rows (attempt numbers 1–4) when all failures are retryable. |
| 8 | Exhausted message is completed safely | The worker ACKs the final main-queue delivery after persisting `undelivered`; it does not publish another wait-queue message or dead-letter the exhausted SMS retry. |
| 9 | Payment remains `COMPLETED` | Notification failure changes only `notifications.notifications` and `notifications.notification_attempts`. Payment, wallet, ledger, audit, outbox, and biller state do not change. |
| 10 | Worker runs as an independent Compose service | `docker compose up --build` starts the API and `notifications-worker` as separate containers; the worker connects to `db` and `rabbitmq` through Compose service names. |

### 1.2 Retry-count convention (confirmed interpretation)

FR-23 in `docs/requirements.md` says: "When the system retries the failed notification, Then the notification is retried 3 times and is then marked undelivered." The Issue #72 prompt explicitly requires "three retry attempts after the initial delivery attempt" unless the specification says three total attempts. It does not say "three total attempts".

**Confirmed convention:** **1 initial attempt + 3 retry attempts = 4 total delivery attempts.**

| Stage | Trigger | Delivery attempt number | `notifications.attempts` after failure | Retry stage / header |
|---|---|---|---|---|
| Initial delivery | Message consumed from `notification.payment`, header absent or `0` | 1 | 1 | None after success; stage 1 wait queue after retryable failure |
| Retry attempt 1 | Wait queue 1 expires and message returns to `notification.payment` | 2 | 2 | Stage 2 wait queue after retryable failure |
| Retry attempt 2 | Wait queue 2 expires | 3 | 3 | Stage 3 wait queue after retryable failure |
| Retry attempt 3 | Wait queue 3 expires | 4 | 4 | No wait queue; `undelivered` after failure |
| Final state | Retry 3 failed | — | 4 | `status = 'undelivered'`, original message ACKed |

**[Gap] Current behavior:** `PaymentNotificationService` (`apps/api/src/modules/notifications/application/payment-notification.service.ts`) has `NOTIFICATION_MAX_ATTEMPTS = 3` and counts total attempts. It stops after 3 attempts (initial + 2 retries). The current unit test `retries only failed channels and marks a notification undelivered after three attempts` asserts this. Issue #72 requires changing this to 4 total attempts and updating that test.

### 1.3 Strictly out of scope

- Approval, chargeback, dispute, or manual refund flows.
- Changes to payment orchestration, biller adapters, wallets, ledger, fees, fraud, or settlement.
- New notification channels or channels other than the existing SMS/push behavior.
- A real SMS provider or new third-party SMS service.
- A new message broker, delayed-message plugin, or retry library.
- Changes to the outbox publishing guarantee or a second notification pipeline.
- New monitoring stack.
- Database schema changes unless review finds a missing constraint that tests prove is needed.

---

## 2. Repository investigation

### 2.1 Workspace and conventions [Verified]

| Area | Actual path / symbol | Verified fact |
|---|---|---|
| Monorepo | `pnpm-workspace.yaml`, `turbo.json`, root `package.json` | pnpm workspace with `apps/*` and `packages/*`; Turbo tasks: `build`, `lint`, `check-types`, `dev`. |
| Apps | `apps/api`, `apps/mock-billers`, `apps/web` | `apps/api` is ESM NestJS (`"type": "module"`, `.js` suffixes in relative imports). `apps/mock-billers` is a separate Express app with its own Dockerfile. |
| Packages | `packages/contracts`, `packages/shared-kernel`, `packages/config` | `@repo/contracts` exports shared `Envelope`, `PaymentCompleted`, `PaymentFailed`, `PaymentUnknown`, `EXCHANGES`, `QUEUES`. `@repo/shared-kernel` exports `Money`, `Clock`, domain errors. |
| API module rules | `apps/api/AGENTS.md`, `apps/api/test/architecture-boundaries.spec.ts` | Feature modules live in `src/modules/<feature>` with `api/`, `application/`, `domain/`, `infrastructure/`, `index.ts`. Domain imports no Nest/Drizzle/pg/amqp. Cross-module imports target `<module>/index.js`. |
| Database migration rule | `apps/api/AGENTS.md`, `apps/api/drizzle.config.ts` | Drizzle schema glob is `./src/modules/*/infrastructure/**/*.schema.ts`; migrations are generated from `apps/api/drizzle/`. One base snapshot; never edit applied migrations. |
| API tests | `apps/api/vitest.config.ts`, `apps/api/vitest.config.e2e.ts`, `apps/api/test/` | Unit tests are `src/**/*.spec.ts`; e2e tests are `apps/api/test/**/*.e2e-spec.ts`. Testcontainers helpers are in `apps/api/test/helpers/postgres-testcontainer.ts` and `rabbitmq-testcontainer.ts`. |
| CI | `.github/workflows/ci.yml` | Runs `pnpm lint`, `pnpm --filter api test`, `pnpm check-types`, `pnpm --filter api openapi:check`, and builds the API Docker image. Existing e2e tests are not run in CI. |
| Docker | `docker-compose.yaml`, `apps/api/Dockerfile` | API is built from `apps/api/Dockerfile`; Compose references `apps/api/.env`; services `api`, `migrate`, `db`, `rabbitmq`, `mock-billers`, `web`. API depends on healthy `db`/`rabbitmq`, completed `migrate`, healthy `mock-billers`. |

### 2.2 Notification module and domain model [Verified]

Paths under `apps/api/src/modules/notifications/`:

| File / symbol | Verified behavior |
|---|---|
| `domain/notification.types.ts` | `NOTIFICATION_CHANNELS = ['sms', 'email', 'push']`; `NOTIFICATION_STATUSES = ['pending', 'sent', 'failed', 'undelivered']`; `NOTIFICATION_ATTEMPT_STATUSES = ['sent', 'failed']`; `RenderedNotification`. |
| `domain/notification-templates.ts` | `NOTIFICATION_TEMPLATES` keyed by `payment.completed`, `payment.failed`, `payment.unknown`; SMS/push/email templates; `renderNotificationFromEnvelope`. SMS template codes `PAYMENT_COMPLETED_SMS`, `PAYMENT_FAILED_SMS`, `PAYMENT_UNKNOWN_SMS`. |
| `application/notification-channel.port.ts` | Tokens `SMS_NOTIFICATION_CHANNEL`, `EMAIL_NOTIFICATION_CHANNEL`, `PUSH_NOTIFICATION_CHANNEL`; `NotificationDeliveryResult` is `{ status: 'sent', channel, providerMessageId, deliveredAt }` or `{ status: 'failed', channel, errorCode, errorMessage, failedAt }`. There is **no retryable/permanent classification** today. |
| `application/notification.repository.port.ts` | `NOTIFICATION_REPOSITORY`; `NotificationRecord` includes `id`, `recipientId`, `paymentId`, `eventType`, `messageId`, `templateCode`, `channel`, `title`, `message`, `params`, `status`, `attempts`, `lastAttemptAt`, `sentAt`, timestamps. `NotificationAttemptRecord` includes `attemptNumber`, `providerMessageId`, `errorCode`, `errorMessage`, `attemptedAt`. `NotificationRepository.create`, `recordAttempt`, `findById`, `findByPaymentId`. |
| `application/payment-notification.service.ts` | `PaymentNotificationService.notify(envelope)` sends SMS and push for each event; creates records; counts attempts; throws `Error('Notification delivery failed ...')` when a channel fails before `NOTIFICATION_MAX_ATTEMPTS`; marks `undelivered` at attempt 3. |
| `infrastructure/payment-notification.consumer.ts` | `PaymentNotificationConsumer` subscribes on `OnModuleInit` to `QUEUES.notification` with `consumerName: 'payment-notification'`, `prefetch: 5`, zod `paymentNotificationPayloadSchema`, `deduplicationStore: PROCESSED_MESSAGE_STORE`. It retries subscription every 1 s on startup failure. |
| `infrastructure/notifications.schema.ts` | PostgreSQL schema `notifications`; tables `notifications` and `notification_attempts`. |
| `infrastructure/drizzle-notification.repository.ts` | `DrizzleNotificationRepository` maps PostgreSQL errors; `recordAttempt` locks the notification row with `FOR UPDATE`, inserts one attempt row, updates status/attempts/timestamps. **It does not guard against overwriting a terminal `sent`/`undelivered` row.** |
| `infrastructure/stub-sms.channel.ts` | `StubSmsChannelAdapter` returns sent by default; when `NOTIFICATIONS_SMS_ALWAYS_FAIL` is truthy returns failure `{ errorCode: 'SMS_STUB_ALWAYS_FAIL', errorMessage: 'SMS stub is configured to always fail' }`. `StubDeliveryRecorder` records attempts in memory. |
| `infrastructure/stub-email.channel.ts`, `stub-push.channel.ts`, `stub-channel.support.ts` | Deterministic stub channels and shared recorder. |
| `infrastructure/notifications-options.ts` | `NotificationsOptions { smsAlwaysFail }`, `NOTIFICATIONS_OPTIONS`, `readNotificationsOptions(env)`. |
| `notifications.module.ts` | Imports `OutboxModule`; wires `NotificationsModule` providers including `PaymentNotificationConsumer`; exports channel tokens and `NOTIFICATION_REPOSITORY`. |
| `index.ts` | Public exports from domain/application; also exports `NotificationsModule`. |

Only two API files outside the module import it:
- `apps/api/src/app.module.ts` imports `NotificationsModule` into the composition root.
- `apps/api/src/modules/payments/application/payment-query.port.ts` imports `NotificationChannel` and `NotificationStatus` types only.

`GetPaymentByReferenceService` currently returns `notifications: []`. No other API module creates notification rows or calls notification delivery.

### 2.3 Outbox and payment completion integration [Verified]

| Area | Actual path / symbol | Verified behavior |
|---|---|---|
| Payment outcome transaction | `apps/api/src/modules/payments/application/biller-outcome.handler.ts` (`BillerOutcomeHandler`) | Payment save, wallet settlement, audit row, and outbox enqueue occur in one transaction. |
| Completed event | `BillerOutcomeHandler.completedEnvelope(payment)` | `messageId = payment-completed:<paymentId>`, `type = payment.completed`, `version = 1`, payload `{ paymentId, reference, customerId, total, billerReference? }`. |
| Failed event | `BillerOutcomeHandler.failedEnvelope(payment, outcome)` | `messageId = payment-failed:<paymentId>`, `type = payment.failed`, payload includes `reason?`, `failureCode?`, `billerReference?`. |
| Unknown event | `BillerOutcomeHandler.unknownEnvelope(payment)` | `messageId = payment-unknown:<paymentId>`, `type = payment.unknown`, payload includes `reason: 'BILLER_TIMEOUT'`. |
| Outbox writer | `OUTBOX_WRITER` (`apps/api/src/modules/outbox/application/outbox.port.ts`) implemented by `DrizzleOutboxStore.enqueue` | Inserts into `messaging.outbox_messages` with `ON CONFLICT (message_id) DO NOTHING` inside the payment transaction. |
| Outbox relay | `apps/api/src/modules/outbox/infrastructure/outbox-relay.worker.ts` (`OutboxRelay`) | Polls `OutboxRelayStore.claimBatch` (`FOR UPDATE SKIP LOCKED` + `available_at` lease) every `MESSAGING_OUTBOX_POLL_MS` (default 1000 ms); publishes via `EVENT_PUBLISHER`; marks `published_at`; failed publishes record `last_error` and backoff. |
| Publisher | `apps/api/src/messaging/rabbitmq-event-publisher.ts` (`RabbitMqEventPublisher`) | Publishes JSON `Envelope` to `EXCHANGES.events` (`paylink.events`) with routing key `envelope.type` using publisher confirms (`RabbitMqClient.publishWithConfirm`). |
| In-memory fallback | `InMemoryEventPublisher`, `InMemoryJobScheduler`, `InMemoryMessageConsumer` | Used when `RABBITMQ_URL` is empty; `OutboxRelay` does not poll when messaging health `isEnabled()` is false. |
| Outbox payment read port | `OUTBOX_PAYMENT_EVENT_READ_PORT` / `DrizzleOutboxStore.listForPayment` | Returns publication state per payment; does not indicate customer delivery. |

**Notification row creation does not happen in the payment transaction.** The payment transaction only writes the outbox event. The notification consumer later creates `notifications.notifications` rows. This matches the existing architecture and should stay unchanged.

### 2.4 RabbitMQ configuration and topology [Verified]

| Area | Actual path / symbol | Verified behavior |
|---|---|---|
| Config | `apps/api/src/config/rabbitmq.config.ts` | `RABBITMQ_URL` optional for API; `RABBITMQ_PREFETCH=10`, `RABBITMQ_CONSUMER_MAX_RETRIES=3`, `RABBITMQ_CONSUMER_RETRY_DELAY_MS=1000`, `RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS=30000`. |
| Client | `apps/api/src/messaging/rabbitmq.client.ts` (`RabbitMqClient`) | One connection, confirm publisher channel, dedicated consumer channels via `createConsumerChannel(prefetch)`; reconnect with exponential backoff 500 ms–30 s; asserts topology at connect; `ensureDelayQueue`, `ensureRetryDelayQueue`, `publishWithConfirm`, `sendToQueueWithConfirm`, `checkHealth`. |
| Topology | `apps/api/src/messaging/rabbitmq.topology.ts` | Exchanges: `paylink.events` (topic, durable), `paylink.jobs` (direct, durable), `paylink.dlx` (direct, durable). Main queues: `QUEUES.notification = 'notification.payment'`, `QUEUES.requery = 'payment.requery'`. DLQs: `notification.payment.dlq`, `payment.requery.dlq` bound to `paylink.dlx`. `notification.payment` is durable, has `x-dead-letter-exchange: paylink.dlx` and routing key `notification.payment.dlq`, and is bound to `paylink.events` with routing key `#`. `payment.requery` is bound to `paylink.jobs` with routing key `payment.requery`. |
| Generic consumer retry | `apps/api/src/messaging/rabbitmq-message-consumer.ts` (`RabbitMqMessageConsumer`) | Manual ack (`noAck: false`); envelope validation via `parseAndValidateEnvelope`; malformed/unrecoverable errors -> `nack(msg, false, false)` -> DLQ; transient thrown errors -> `x-retry-count` header checked against `maxRetries` (default 3), publish to `<queue>.retry.delay.<delayMs>` with publisher confirm, then ACK; after max retries -> DLQ. |
| Generic retry wait queue | `assertRetryDelayQueue` in `rabbitmq.topology.ts` | Durable queue `<queue>.retry.delay.<delayMs>`, `x-message-ttl: delayMs`, `x-dead-letter-exchange: ''`, `x-dead-letter-routing-key: <queue>`. |
| Delayed jobs / wait-queue precedent | `apps/api/src/messaging/rabbitmq-job-scheduler.ts`, `assertDelayQueue`, `PaymentRequeryScheduler`, `PaymentRequeryConsumer` | Payment re-query already uses three TTL wait queues (`payment.requery.delay.<delayMs>`) that dead-letter back to `payment.requery`; one consumer handles all attempts; `payment-requery` payload carries `attempt` 1..3. This is the closest existing convention for Issue #72. |
| Deduplication | `apps/api/src/modules/outbox/infrastructure/processed-messages.schema.ts`, `drizzle-processed-message.store.ts` | `messaging.processed_messages` unique `(consumer_name, message_id)`; `processOnce` runs handler inside a PostgreSQL transaction and rolls back the dedup insert if the handler throws. |
| Health | `MESSAGING_HEALTH`, `RabbitMqClient.checkHealth` | Checks exchange `EXCHANGES.events` when enabled. |

### 2.5 Existing SMS provider abstraction and tests [Verified]

- There is one SMS implementation: `StubSmsChannelAdapter` in `apps/api/src/modules/notifications/infrastructure/stub-sms.channel.ts`.
- `SmsNotificationRequest` has `recipientId`, `notificationId?`, `eventType?`, `metadata?`, `phoneNumber?`, `message`.
- `SmsNotificationChannel.send` returns a `NotificationDeliveryResult` and currently cannot tell the caller whether a failure is retryable.
- Existing tests:
  - `apps/api/src/modules/notifications/application/payment-notification.service.spec.ts`: unit tests for templates, duplicate delivery, and retry-until-undelivered (currently 3 total attempts).
  - `apps/api/src/modules/notifications/infrastructure/stub-channels.spec.ts`: stub success/failure behavior.
  - `apps/api/src/modules/notifications/domain/notification-templates.spec.ts`: template rendering.
  - `apps/api/src/modules/notifications/infrastructure/notifications-options.spec.ts`: `NOTIFICATIONS_SMS_ALWAYS_FAIL` parsing.
  - `apps/api/test/notifications.e2e-spec.ts`: real PostgreSQL notification repository/channel tests.
  - `apps/api/test/payment-notifications.e2e-spec.ts`: real PostgreSQL + RabbitMQ tests for delivery and duplicate message handling. It imports `NotificationsModule`, starts its consumer, and asserts notifications become `sent`.
  - `apps/api/src/messaging/rabbitmq-message-consumer.spec.ts`: generic transport retry/DLQ behavior.
- Testcontainer helpers:
  - `apps/api/test/helpers/postgres-testcontainer.ts` (`startPostgresTestDatabase`, image `postgres:18-alpine`, applies migrations from `apps/api/drizzle`).
  - `apps/api/test/helpers/rabbitmq-testcontainer.ts` (`startRabbitMqTestBroker`, image `rabbitmq:4-management-alpine`).
- `apps/api/test/payment-happy-path.e2e-spec.ts` already creates a real ElectroCo payment through `AppModule`, checks wallet/ledger/audit/outbox rows, and uses `createMockBillers` from `apps/mock-billers/src/app.ts`. This test is the base for the payment-isolation acceptance test.

### 2.6 Docker and health [Verified]

- `apps/api/Dockerfile` is a single-purpose API Dockerfile: `node:24-slim`, pnpm 11.25.0, copies package manifests, installs with `--frozen-lockfile`, copies `packages` and `apps/api`, builds `@repo/shared-kernel`, `@repo/contracts`, and `api`, runs `node dist/main`.
- `docker-compose.yaml` services:
  - `api` builds `apps/api/Dockerfile`, uses `env_file: ./apps/api/.env`, overrides `DATABASE_URL=postgres://postgres:dev@db:5432/paylink`, `RABBITMQ_URL=amqp://paylink:dev@rabbitmq:5672`, biller URLs, callback URL/secret, CORS; `depends_on` healthy `db`, healthy `rabbitmq`, completed `migrate`, healthy `mock-billers`.
  - `migrate` builds `apps/api/Dockerfile`, command `pnpm db:migrate`, depends on healthy `db`/`rabbitmq`, `restart: "no"`.
  - `db` `postgres:18-alpine` healthcheck `pg_isready`.
  - `rabbitmq` `rabbitmq:4-management-alpine` healthcheck `rabbitmq-diagnostics -q ping`.
  - `mock-billers` builds `apps/mock-billers/Dockerfile`.
  - `web` builds `apps/web`.
- API health: `GET /health` in `apps/api/src/common/health/health.controller.ts` checks `DATABASE_HEALTH` and `MESSAGING_HEALTH`; returns `{ status, timestamp, checks: { database, rabbitmq } }` or 503.
- Logging: Nest `Logger`; notification logger port `NestPaymentNotificationLogger` maps `info/warn/error` to Nest logger with structured context. API uses `@nestjs/observe` with `serviceId: 'api'`.
- Environment example: `.env.example` documents `DATABASE_URL`, `RABBITMQ_URL`, optional `RABBITMQ_*`, `NOTIFICATIONS_SMS_ALWAYS_FAIL`, `OBSERVE_*`, JWT, billers.

### 2.7 ADR and plan conventions [Verified]

Relevant accepted ADRs:
- `docs/adr/0003-idempotency.md`
- `docs/adr/0004-transactional-outbox.md` — outbox at-least-once publishing; consumers must deduplicate on `messageId`.
- `docs/adr/0015-idempotent-rabbitmq-consumers.md` — DB-backed `processed_messages`, manual ACK after commit, bounded delayed retries via TTL queues, DLQ for malformed/exhausted messages.
- `docs/adr/0016-notifications-infrastructure.md` — notification ports, stub adapters, templates, PostgreSQL schema, statuses `pending|sent|failed|undelivered`, `NOTIFICATIONS_SMS_ALWAYS_FAIL`.
- `docs/adr/0018-bill-inquiry.md` and later outcome ADRs establish the payment/outbox pipeline.
- Existing implementation plans live under `docs/plans/` (for example `docs/plans/issue-61-implementation-plan.md`). Issue #72 plan belongs at `docs/plans/issue-72-implementation-plan.md`.

---

## 3. Current notification architecture

### 3.1 Current flow [Verified]

1. Payment outcome reaches `BillerOutcomeHandler.applyBillerOutcome` in `apps/api`.
2. The handler commits payment state, wallet settlement, audit row, and one `payment.completed`, `payment.failed`, or `payment.unknown` outbox event in the same PostgreSQL transaction (`Envelope.messageId` deterministic per payment/event type).
3. `OutboxRelay` (inside the API process) claims committed rows and publishes envelopes to `paylink.events` via `RabbitMqEventPublisher` (publisher confirms).
4. The queue `notification.payment` is bound to `paylink.events` with `#`; any event published to that exchange reaches this queue.
5. `PaymentNotificationConsumer` in the API process consumes `notification.payment` through `MESSAGE_CONSUMER`, with `PROCESSED_MESSAGE_STORE` deduplication inside a PostgreSQL transaction.
6. `PaymentNotificationService.notify` renders SMS and push templates, creates notification rows per `(messageId, channel)`, calls the SMS/push stub channels, records each attempt, and updates status.
7. On a failed channel before attempt 3, the service throws a generic error. `RabbitMqMessageConsumer` treats it as a transient handler failure and moves the original message to `<queue>.retry.delay.<delayMs>` with header `x-retry-count` (exponential backoff 1 s, 2 s, 4 s ... capped at 30 s by default). It ACKs the original only after the wait-queue publish succeeds. After 3 transport retries, the message is dead-lettered to `notification.payment.dlq`.
8. On the third delivery attempt (by `NOTIFICATION_MAX_ATTEMPTS = 3`), the service marks the notification `undelivered` and does not throw, so the delivery succeeds and the message is ACKed.

### 3.2 Current behavior in relation to Issue #72 [Gap analysis]

| Issue #72 expectation | Current behavior | Gap |
|---|---|---|
| Dedicated `notifications-worker` application | Consumer and delivery logic run inside `apps/api` (`NotificationsModule` in `AppModule`). | **[Gap]** Must extract into separate app/container. |
| Initial attempt + 3 retries | `NOTIFICATION_MAX_ATTEMPTS = 3` total attempts (initial + 2 retries). | **[Gap]** Must count 4 total attempts (initial + 3 retries). |
| RabbitMQ wait queues for notification retries | Generic `RabbitMqMessageConsumer` uses `<queue>.retry.delay.<delayMs>` and `x-retry-count`; this is transport retry, not explicit SMS retry policy. It happens to act as a delayed retry today. | **[Gap]** Issue asks for explicit retry semantics independent of broker redelivery. Need dedicated notification retry wait queues and headers, or a clearly separated reused wait-queue path with DB-authoritative attempt count. |
| Retryable vs permanent SMS errors | `NotificationDeliveryResult.failed` has only `errorCode`/`errorMessage`; all failures are retried. | **[Gap]** Must classify and bypass wait queues for permanent failures. |
| Status lifecycle | `pending`, `failed`, `sent`, `undelivered`. Stub can fail; service marks `failed` then `undelivered` on 3rd failure. | Mostly present. Need preserve statuses and add terminal guards. |
| Payment isolation | Worker currently runs in API process; `NotificationsModule` only injects notification repository and channels, so it does not change payments today. | **[Gap]** Extraction must prove isolation in a separate process. |
| Health/readiness for worker | API has `GET /health`; no worker app or health endpoint. | **[Gap]** Add worker health/readiness. |
| Idempotency and crash safety | `processed_messages` dedup rolls back when service throws; after extraction, same `messageId` must return for retries, so current dedup pattern cannot simply be reused. | **[Gap]** Need DB-authoritative notification state and explicit stale/duplicate handling. |

### 3.3 Important distinction: notification state vs payment state [Verified]

The payment transaction commits the payment as final before the notification consumer runs. The notification consumer reads no payment table and calls no payment service. `BillerOutcomeHandler` is not invoked by the notification flow. Therefore, with the current modular boundaries, SMS failure cannot move a `COMPLETED` payment to another state. The worker extraction must preserve this by limiting worker dependencies and database writes to the `notifications` schema.

---

## 4. Worker extraction design

### 4.1 Required boundary

**[Proposed]** Create a new NestJS application `apps/notifications-worker` and move notification delivery runtime code out of `apps/api`. The worker must not import from `apps/api` at runtime (no `../../api/...` imports, no dependency on the API package).

To reuse domain and transport code without making the worker depend on `apps/api`, extract shared code into small workspace packages. The smallest useful split is:

1. **`packages/notifications` (`@repo/notifications`)** — notification domain and application rules, persistence, stub channels.
   - Move from `apps/api/src/modules/notifications/`:
     - `domain/notification.types.ts`
     - `domain/notification-templates.ts`
     - `application/notification-channel.port.ts`
     - `application/notification.repository.port.ts`
     - `application/payment-notification.service.ts` (evolve into `NotificationDeliveryService` or keep name and change semantics)
     - `application/payment-notification.port.ts`
     - `infrastructure/notifications.schema.ts`
     - `infrastructure/drizzle-notification.repository.ts`
     - `infrastructure/notifications-options.ts`
     - `infrastructure/stub-sms.channel.ts`, `stub-email.channel.ts`, `stub-push.channel.ts`, `stub-channel.support.ts`
     - `infrastructure/nest-payment-notification.logger.ts` (or worker logger adapter)
   - Package must be importable from both API and worker. It can stay plain TypeScript classes with explicit wiring; avoid Nest decorators in domain/application layers.
   - API keeps a thin compatibility surface at the old paths:
     - `apps/api/src/modules/notifications/index.ts` re-exports types/ports as needed.
     - `apps/api/src/modules/notifications/infrastructure/notifications.schema.ts` can re-export the schema from `@repo/notifications` so `drizzle.config.ts` discovery and existing migration checks still work, or the schema discovery config is updated together with tests (see section 16).
     - `apps/api/src/modules/notifications/notifications.module.ts` stays as a thin Nest module (for existing read-model types and tests), but **does not register `PaymentNotificationConsumer`**.
   - **[Proposed]** Worker owns a new `NotificationDeliveryConsumer`; API's `PaymentNotificationConsumer` is removed from `NotificationsModule` providers so only one consumer exists.

2. **`packages/messaging` (`@repo/messaging`)** — existing RabbitMQ client, topology, consumer, envelope validation, tokens, and config parsing.
   - Move/copy the reusable code currently in `apps/api/src/messaging/` (excluding feature imports) plus the shared config parsing needed by the worker (`RabbitMqConfig`, defaults).
   - API imports from `@repo/messaging` (its `src/messaging/index.ts` can re-export the public surface to minimize churn and keep architecture tests stable).
   - This gives the worker the same reconnecting client, dedicated consumer channel, prefetch, manual ACK, envelope validation, publisher confirms, and wait-queue assertion helpers.

3. **Shared database wiring (`@repo/database`)** — **[Proposed]** extract `apps/api/src/database/` (`DatabaseModule`, `PostgresDatabaseHealth`, connection tokens) and `config/database.config.ts` into `packages/database`, or add a small equivalent module in the worker that uses the same env names and Nest lifecycle. The preferred approach is a shared package so API and worker use the same pool/shutdown behavior. If extraction is rejected as too broad, the worker may contain a small database module that only connects to PostgreSQL with `DATABASE_URL`; it still must not import `apps/api`.

4. **Shared test helpers (optional but preferred)** — extract `apps/api/test/helpers/postgres-testcontainer.ts` and `rabbitmq-testcontainer.ts` into `packages/test-support` so API and worker e2e tests use one real PostgreSQL/RabbitMQ harness.

**[Assumption]** The package split above is a larger repo change than simply copying files into the worker. It is proposed because Issue #72 says: "Do not make the worker depend on the API application at runtime just to reuse a service" and "Do not duplicate notification business rules between the API and worker." A simpler alternative (duplicating consumer/client files inside the worker) is rejected because it risks drift in ack/retry rules.

### 4.2 Worker application files [Proposed]

```text
apps/notifications-worker/
  package.json
  tsconfig.json
  tsconfig.build.json
  nest-cli.json
  Dockerfile
  src/
    main.ts
    app.module.ts
    config/
      worker.config.ts          # parse and validate worker env
    infrastructure/
      notification-delivery.consumer.ts
      notification-retry.publisher.ts
      notification-delivery-logger.ts
      worker-health.controller.ts
    worker.module.ts
  test/
    notification-retries.e2e-spec.ts
    notification-payment-isolation.e2e-spec.ts
    notification-worker.e2e-spec.ts
```

Package name: `notifications-worker` (matching workspace naming style of `api` and `mock-billers`). Scripts: `build`, `start`, `start:prod`, `dev`, `lint`, `check-types`, `test`, `pretest` (build workspace deps), `test:e2e`.

### 4.3 Startup, consumer, and shutdown [Proposed]

- `main.ts`:
  - `NestFactory.create(AppModule)`, `app.enableShutdownHooks()`.
  - Optional HTTP server for health on `WORKER_PORT` (default `3001`, separate from API port `3000`) exposing `GET /health`.
  - Do not expose the worker port publicly in Compose unless needed; the Compose healthcheck runs inside the container.
- `AppModule`:
  - `ConfigModule.forRoot({ isGlobal: true, load: [databaseConfig, rabbitmqConfig, notificationsWorkerConfig], validate: ... })`.
  - `DatabaseModule`, `MessagingModule`, `NotificationsWorkerModule`.
  - `NotificationsWorkerModule` wires `NOTIFICATION_REPOSITORY`, `SMS_NOTIFICATION_CHANNEL`, `PUSH_NOTIFICATION_CHANNEL`, `NOTIFICATION_DELIVERY_SERVICE`, `NotificationRetryPublisher`, `NotificationDeliveryConsumer`, logger adapter.
- `NotificationDeliveryConsumer`:
  - `OnModuleInit`: subscribe to `QUEUES.notification` (`notification.payment`) with `consumerName: 'notifications-worker'`, payload schema, configurable prefetch (default 5).
  - Retry subscription like existing consumer (`STARTUP_RETRY_MS = 1000`) when RabbitMQ is not ready.
  - Handle lost subscription after reconnect: existing `RabbitMqMessageConsumer` removes closed subscriptions but has no resubscribe callback. **[Proposed]** add a subscription-closed callback/event to `MessageConsumer`/`RabbitMqMessageConsumer`, and have the worker resubscribe when its channel closes. If a callback is too broad, the worker can poll `MESSAGING_HEALTH` and re-subscribe when the subscription is not active; this is a small justified correction and must be tested.
  - `OnApplicationShutdown`: cancel subscription, wait for in-flight handler completion (consumer already awaits in-flight in `RabbitMqMessageConsumer.onApplicationShutdown`), close HTTP server/pool via Nest shutdown hooks.
- `NotificationRetryPublisher`:
  - On startup, assert the three wait queues idempotently on the shared channel/topology (or lazily via `ensureNotificationWaitQueue`).
  - Publish retry messages to wait queues with publisher confirms (`RabbitMqClient.sendToQueueWithConfirm`) and persistent delivery.
- Worker is independent: no API HTTP controllers, auth, payments, wallets, outbox relay, or biller integration modules.

### 4.4 Configuration [Proposed]

Use existing conventions (environment variables, no secrets hardcoded):

| Variable | Required for worker | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | Yes | — | PostgreSQL connection, same `paylink` database |
| `RABBITMQ_URL` | Yes | — | AMQP URL, Compose internal `amqp://paylink:dev@rabbitmq:5672` |
| `NOTIFICATIONS_WORKER_PORT` | No | `3001` | Health HTTP server port |
| `NOTIFICATIONS_PREFETCH` | No | `5` | Worker consumer prefetch |
| `NOTIFICATIONS_MAX_RETRIES` | No | `3` | Retry attempts after initial attempt; must be `3` for Issue #72 default; validation should reject negative values; tests may lower it only in isolated unit tests |
| `NOTIFICATIONS_RETRY_DELAYS_MS` | No | `60000,300000,900000` | Exactly 3 positive integer delays in ms for retry 1, 2, 3 |
| `NOTIFICATIONS_SMS_ALWAYS_FAIL` | No | `false` | Existing stub flag; when true, SMS stub fails (see section 7 for mode) |
| `NOTIFICATIONS_SMS_FAILURE_MODE` | No | `retryable` when always-fail is on | Proposed stub control: `retryable` or `permanent`; or a scripted failure list for tests |
| `RABBITMQ_CONSUMER_MAX_RETRIES`, `RABBITMQ_CONSUMER_RETRY_DELAY_MS`, `RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS` | No | existing defaults | Only for unexpected infrastructure/processing failures handled by generic transport retry; not the SMS retry counter |
| `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET` | No | placeholders | If Observe is reused with `serviceId: 'notifications-worker'` |
| `NODE_ENV` | No | `development` | Runtime mode |

Validation rules:
- Worker should fail fast at startup if `DATABASE_URL` or `RABBITMQ_URL` is missing or invalid (unlike API where RabbitMQ is optional); or connect with retry if RabbitMQ is temporarily unavailable. **[Proposed]** require non-empty URLs; DB pool creation and RabbitMQ connection retry handle temporary outages after process start.
- Validate `NOTIFICATIONS_RETRY_DELAYS_MS`: exactly `NOTIFICATIONS_MAX_RETRIES` (default 3) positive integers; invalid config fails startup with a clear error.
- No JWT/auth secrets are needed by the worker.
- Compose sets `DATABASE_URL` and `RABBITMQ_URL` using service hostnames `db` and `rabbitmq`, never `localhost`.

---

## 5. Retry semantics

### 5.1 Authoritative attempt counter

**[Proposed]** The authoritative state is the PostgreSQL notification row (`notifications.notifications`) plus its attempt log (`notifications.notification_attempts`). RabbitMQ headers are routing metadata only and are validated; RabbitMQ's delivery count/redelivery flag is **not** used as the SMS retry counter.

- `notifications.attempts` starts at `0` when the notification row is created.
- Each completed delivery attempt increments `attempts` by 1 inside `recordAttempt` (the existing repository already does `attempts: existing.attempts + 1` after locking).
- Attempt numbers in `notification_attempts.attempt_number` are 1-based (`CHECK attempt_number > 0`).
- `attempts` after a delivery equals the number of completed attempts (success or failure).
- Initial delivery is attempt number `1` (after it, `attempts = 1` if it ran).
- Retry 1 is attempt number `2`; retry 2 is attempt number `3`; retry 3 is attempt number `4`.
- Maximum total attempts = `1 + maxRetries` = `4` with default `maxRetries = 3`.
- Exhaustion condition: an attempt failed and `attemptNumber >= 1 + maxRetries` (i.e. `attempts >= 4` after persisting the failed attempt). Then mark `undelivered` and do not schedule a wait queue.

### 5.2 Header contract

- Retry messages carry header `x-notification-retry-count` (integer, 0-based retry stage):
  - absent or `0` = initial delivery message;
  - `1` = retry attempt 1 message (after initial failure);
  - `2` = retry attempt 2 message;
  - `3` = retry attempt 3 message.
- The worker validates the header: integer in `[0, maxRetries]`; non-numeric, negative, or greater than `maxRetries` is invalid and must not cause a provider call. **[Proposed]** invalid header on an otherwise valid envelope is treated as a permanent message error (log + route to `notification.payment.dlq`) so it cannot loop.
- `x-retry-count` (generic transport retry header) is separate and is not read by the notification delivery logic.
- Retry messages preserve the original envelope body (`messageId`, `type`, `version`, `occurredAt`, `payload`), `contentType`, and existing headers; the worker adds/updates `x-notification-retry-count`.
- For diagnostics, the worker can also add `x-notification-attempt` (the 1-based attempt this message requests) but must not trust it over the DB.

### 5.3 Worker decision algorithm

For each valid message on `notification.payment`:

1. Validate envelope and payment payload (existing zod schema; add optional `failureCode` if templates/contracts need it).
2. Resolve or create notification rows for the active channels (`sms`, `push`) keyed by `(messageId, channel)` using the existing unique index `notifications_message_channel_uq`. Creation uses `pending`, `attempts = 0`. If the row already exists, load it.
3. For each channel row that is not terminal (`status NOT IN ('sent', 'undelivered')`):
   - Acquire a database row lock (`SELECT ... FOR UPDATE`) for that notification before deciding and sending. **[Proposed]** hold this lock through the provider call and attempt persistence (see section 9 for trade-off). This serializes concurrent deliveries of the same notification and prevents duplicate sends.
   - Read `a = row.attempts` and `r = header x-notification-retry-count` (default 0).
   - Cases:
     - **Terminal row** (`sent`/`undelivered`): do not call provider; keep status. If all channels terminal, ACK original message.
     - **`a === r` and `a < 1 + maxRetries`**: this message is the valid delivery for attempt `a + 1`. Call the channel (`SmsNotificationChannel.send` / `PushNotificationChannel.send`) with request metadata including `notificationId`, `eventType`, and attempt idempotency key if supported. Classify the result.
       - Success: record attempt `status='sent'`, `nextNotificationStatus='sent'`, `providerMessageId`, `sentAt`.
       - Retryable failure: record attempt `status='failed'`, `nextNotificationStatus='failed'`, sanitized error code/message. If after increment `attempts >= 1 + maxRetries`, set `nextNotificationStatus='undelivered'` instead and mark exhausted. Else schedule retry stage `attempts` on the wait queue after commit.
       - Permanent failure: record attempt failed, `nextNotificationStatus='undelivered'` immediately; do not schedule a retry.
     - **`a === r + 1`** (this stage's attempt was already persisted but the original message was redelivered because ACK failed, or the process crashed after commit): do not call the provider again. If the last attempt was retryable failure and `a < 1 + maxRetries`, publish the next wait-queue message for stage `a` (reconciliation) and ACK. If terminal, just ACK.
       - This path must be able to tell the last attempt outcome; inspect the latest `notification_attempts` row (`status`, `error_code`) or store a small last-outcome check. It must never overwrite terminal state.
     - **`a > r + 1`**: stale duplicate message from an older stage; do not call provider, do not overwrite newer state; ACK once all rows are terminal or a newer stage is already persisted. To avoid losing a retry after a crash, if the row is still `failed` with `a < maxAttempts`, schedule stage `a` if no schedule is known; duplicate wait messages are safe because the next delivery applies the same `a === r` check.
     - **`a < r`**: message claims a future retry stage before earlier attempts were persisted; treat as invalid/stale message. **[Proposed]** do not call provider; log and route to DLQ or ACK without state change. This cannot happen from a correct worker because it only schedules stage `attempts` after persisting failure.
4. Derive the event's terminal condition for ACK: the message is complete when every active channel row is terminal, or when a retry wait-queue message was successfully published with confirm. If some channels are terminal and one still needs retry, publish one retry message for the event; the next retry skips terminal channels (`sent`/`undelivered`) and only processes the failed channel. This preserves existing multi-channel behavior without duplicate push/SMS sends.
5. On success/permanent/exhausted final failure with no wait message: ACK the original message only after the DB transaction commits.
6. On retry scheduling: commit the failed attempt first, publish the wait-queue message with publisher confirm, then ACK the original message.

### 5.4 Concurrency and redelivery distinction

- **Broker redelivery** (consumer crash/unacked message, `msg.fields.redelivered = true`) does not increment `x-notification-retry-count` and does not count as an SMS retry by itself. It re-runs the decision algorithm against DB state. If no attempt was persisted, it can perform the same attempt again (at-least-once); if the attempt was persisted, reconciliation avoids calling the provider again.
- **Intentional SMS retry** is a message published by the worker to a stage wait queue with an incremented `x-notification-retry-count` and a persisted failed attempt row. That is the only path that advances the retry stage.
- RabbitMQ's generic `x-retry-count` for transport errors is never used to cap SMS delivery attempts. Generic transport retries handle infrastructure errors (for example DB unavailable or unexpected worker exception) and are bounded by `RABBITMQ_CONSUMER_MAX_RETRIES`; they must not change notification `attempts` or status by themselves.

---

## 6. RabbitMQ topology

### 6.1 Existing topology to preserve [Verified]

- Exchange: `EXCHANGES.events = 'paylink.events'` (topic, durable).
- Main queue: `QUEUES.notification = 'notification.payment'` (durable).
- Main binding: `notification.payment` bound to `paylink.events` with routing key `#` today. Payment events use routing key equal to `envelope.type`: `payment.completed`, `payment.failed`, `payment.unknown`.
- Main queue DLX: `paylink.dlx` (direct, durable), routing key `notification.payment.dlq`; DLQ `notification.payment.dlq` bound to `paylink.dlx` with key `notification.payment.dlq`.
- Existing examples of native TTL wait queues:
  - `assertRetryDelayQueue`: `<queue>.retry.delay.<delayMs>` with `x-message-ttl`, `x-dead-letter-exchange: ''`, `x-dead-letter-routing-key: <queue>` — used by generic `RabbitMqMessageConsumer` retries.
  - `assertDelayQueue`: `<queue>.delay.<delayMs>` with `x-message-ttl`, `x-dead-letter-exchange: EXCHANGES.jobs`, `x-dead-letter-routing-key: <queue>` — used by `RabbitMqJobScheduler` delayed jobs.
  - Payment re-query uses 3 TTL wait queues that dead-letter back to `payment.requery`; one consumer handles all attempts.

### 6.2 Proposed notification retry wait-queue design [Proposed]

Use native RabbitMQ queue-level TTL + dead-lettering, matching the existing convention. No RabbitMQ delayed-message plugin is added.

**Dedicated wait queue per retry stage, with delay in the queue name** (so a config change does not fail with `PRECONDITION_FAILED` when queue arguments are immutable):

| Stage | Queue name (with defaults) | TTL argument | Dead-letter exchange | Dead-letter routing key | Purpose |
|---|---|---|---|---|---|
| Retry 1 | `notification.payment.wait.1.60000` | `x-message-ttl: 60000` | `''` (default exchange) | `notification.payment` | Holds messages after initial retryable failure; expires into main queue |
| Retry 2 | `notification.payment.wait.2.300000` | `x-message-ttl: 300000` | `''` | `notification.payment` | Holds messages after retry 1 failure |
| Retry 3 | `notification.payment.wait.3.900000` | `x-message-ttl: 900000` | `''` | `notification.payment` | Holds messages after retry 2 failure |

- General name helper: `notificationWaitQueueName(stage, delayMs) = `${QUEUES.notification}.wait.${stage}.${delayMs}``.
- All wait queues are durable.
- Published retry messages are persistent (`persistent: true`), `contentType: 'application/json'`, preserve `messageId`, `type`, and envelope body, and carry `x-notification-retry-count = stage` (and optional `x-notification-attempt`).
- Wait queues are shared per stage across all messages/notifications; they are not per-notification queues. A queue is dedicated per retry stage (and delay value) and shared by all notifications using that stage. This is simpler than per-notification queues and matches `PaymentRequery` sharing one wait-queue set per queue/stage.
- The wait queue is asserted by the worker at startup (and lazily before publish if needed) using `assertQueue` with durable and the queue arguments above; the publisher uses publisher confirms (`sendToQueueWithConfirm`) before ACK of the original main message.
- No binding is needed for wait queues: messages are published directly to the queue via the default exchange; expired messages dead-letter via the default exchange to main queue name `notification.payment`. Alternatively, use a direct exchange; the existing `assertRetryDelayQueue` convention uses the default exchange and is preferred.
- Main queue binding: keep existing `notification.payment` bound to `paylink.events` with `#` for minimal behavior change **[Assumption]**. Optional narrowing to `payment.completed`, `payment.failed`, `payment.unknown` (or `payment.#`) reduces unrelated events; if approved, update `setupRabbitMqTopology` and topology tests together and remember existing queue bindings must be removed (`unbindQueue`) because adding bindings does not remove old `#`.
- Final exhausted behavior:
  - After retry 3 fails and `undelivered` is committed, the worker ACKs the final main-queue message. It does **not** publish to any wait queue and does **not** `nack` to DLQ for this business outcome.
  - Malformed envelopes, invalid headers, unsupported event payloads, and unrecoverable processing errors still follow existing consumer behavior: `nack(msg, false, false)` to `notification.payment.dlq` via `paylink.dlx`.
  - If an infrastructure error prevents persistence, the message is not ACKed; generic transport retry/DLQ behavior applies (bounded; separate from SMS retry count).

### 6.3 Retry delay policy

Existing ADRs do not define an SMS retry delay. `RABBITMQ_CONSUMER_RETRY_DELAY_MS` (default 1 s) belongs to generic transport retries, not SMS delivery retries. FR-23 only says "retried 3 times". Therefore the delay is a **[Proposed]** policy requiring approval:

- Default per-stage delays: retry 1 = `60_000 ms` (1 min), retry 2 = `300_000 ms` (5 min), retry 3 = `900_000 ms` (15 min). This is consistent with the existing `PAYMENT_REQUERY_DELAYS_SECONDS` pattern (`60,300,900`) documented in `.env.example`.
- [Assumption] Product may prefer a different SMS schedule (for example 30 s, 2 min, 5 min). The queue names include the delay, so changing env values creates a new queue set; old queue bindings/queues can be cleaned up operationally. Tests must set small delays (for example `100,200,300` ms) via env so they run quickly.
- Ready-to-approve config name: `NOTIFICATIONS_RETRY_DELAYS_MS` (exactly 3 values). `NOTIFICATIONS_MAX_RETRIES` defaults to 3; keep 3 for acceptance.

### 6.4 Trade-offs

| Option | Trade-off | Decision |
|---|---|---|
| Fixed delay | Simple; may hammer a provider during an outage. | Not chosen; per-stage increasing delays are proposed. |
| Increasing delay/backoff with separate wait queue per stage | Clear stage-specific TTL, no head-of-line blocking, matches re-query precedent; needs 3 queue definitions. | **[Proposed]** chosen. |
| Shared single wait queue with delay metadata | Fewer queues, but RabbitMQ queue-level TTL is shared; per-message TTL can cause head-of-line blocking when messages have different delays, and changing delay is harder. | Rejected. |
| `rabbitmq_delayed_message_exchange` plugin | Extra plugin not shown to be installed; Issue #72 forbids adding one without demonstration/justification. | Rejected. |
| Reuse generic `x-retry-count` / `.retry.delay.<ms>` path | Existing infra, but conflates broker redelivery/transport retries with SMS attempts and caps total at 3 attempts today; also same header semantics needed by two different retry layers. | Rejected for SMS attempt counting; generic transport retry remains for infrastructure failures only. |

### 6.5 Topology diagram in words

- Event route: `BillerOutcomeHandler` -> PostgreSQL `messaging.outbox_messages` -> `OutboxRelay` -> `paylink.events` (topic, routing key `payment.<event>`) -> `notification.payment` (main queue) -> `notifications-worker`.
- Retry route: worker -> default exchange publish to `notification.payment.wait.<stage>.<delayMs>` -> TTL expires -> dead-letter to `''` / `notification.payment` -> worker consumes again (same message with `x-notification-retry-count = stage`).
- Failure route: invalid/unrecoverable main message -> `paylink.dlx` -> `notification.payment.dlq`.

---

## 7. Error classification

### 7.1 Current provider contract [Verified]

`NotificationDeliveryResult` in `apps/api/src/modules/notifications/application/notification-channel.port.ts`:

```text
sent   -> { status: 'sent', channel, providerMessageId, deliveredAt }
failed -> { status: 'failed', channel, errorCode, errorMessage, failedAt }
```

No field says whether a failure may succeed later. `StubSmsChannelAdapter` returns `SMS_STUB_ALWAYS_FAIL` for all failures when enabled.

### 7.2 Proposed smallest contract change [Proposed]

Add `retryable: boolean` to the failed variant of `NotificationDeliveryResult`:

```text
failed -> {
  status: 'failed',
  channel,
  errorCode: string,
  errorMessage: string,
  failedAt: Date,
  retryable: boolean
}
```

- Provider adapters must set `retryable` during error normalization.
- For existing stub tests and `NOTIFICATIONS_SMS_ALWAYS_FAIL`, set `retryable: true` so existing retry behavior remains deterministic but now has 4 total attempts per Issue #72. Update existing tests that expect 3 attempts.
- Add a stub failure mode for tests and manual verification: **[Proposed]** `NOTIFICATIONS_SMS_FAILURE_MODE=retryable|permanent` (default `retryable` when `NOTIFICATIONS_SMS_ALWAYS_FAIL=true`) with distinct safe codes, for example:
  - retryable mode: `SMS_STUB_RETRYABLE_FAILURE` (or keep existing `SMS_STUB_ALWAYS_FAIL` for backward compatibility; map simple messages);
  - permanent mode: `SMS_INVALID_RECIPIENT`.
- Alternatively, a test-only stub can expose a scripted sequence of failures; production env only needs a mode switch. Avoid adding a new provider integration in this issue.

### 7.3 Classification rules [Proposed]

| Class | Examples (normalized error codes/statuses) | Action |
|---|---|---|
| Retryable | Provider timeout, network/connection failure, HTTP 408/429, HTTP 5xx, provider rate limiting, temporary provider outage, provider server error, unknown thrown transport exception | Record failed attempt; if attempts < 4, mark `failed` and schedule next wait-queue retry; if attempts = 4, mark `undelivered` and ACK. |
| Permanent | Invalid phone number, invalid recipient data, unsupported destination, malformed notification payload/message, HTTP 400/401/403/404/422 provider rejection that cannot succeed on retry, template/render failure before send | Record failed attempt with safe error code; mark `undelivered` immediately; do not publish to a wait queue; ACK original. |
| Unknown provider failure code without classification | Provider returned `failed` with an unrecognized `errorCode` and no `retryable` value | **[Proposed]** default to `retryable: false` (fail closed, mark `undelivered` with safe code) to avoid retrying a permanent rejection; unknown *thrown exceptions* from transport are treated as retryable with the same 3-retry budget. Approval needed for this default. |
| Thrown adapter exception | Unexpected `Error` from `send` (network stack error, timeout) | Normalize to safe retryable failure (or let a small wrapper convert to `NotificationDeliveryResult` failed retryable); never expose raw message to the customer. |
| DB unavailable / worker persistence error | PostgreSQL connection failure while loading/locking/recording | Do not call provider if state cannot be loaded; do not ACK; rethrow as infrastructure failure so existing generic transport retry handles it. This does not increment `notification.attempts`. |
| Invalid message/envelope/header | Malformed JSON, missing envelope fields, invalid payload schema, invalid retry header | Reject to `notification.payment.dlq` without creating/sending a notification; log safe metadata. |

### 7.4 Safe error diagnostics

- Persist `notification_attempts.error_code` (varchar 64) and a sanitized, bounded `error_message` (short fixed message from the adapter/mapping, not raw provider body, credentials, phone number, or internal stack trace).
- Worker logs include `notificationId`, `paymentId`/reference, `messageId`, `channel`, `attempt`, `retryStage`, `errorCode`, `retryable`, and queue names. Do not log `recipientId` phone data or full provider payloads.
- Never expose raw provider errors through an API response; the worker has no customer HTTP response path. Customer-facing failure wording remains in payment templates/contracts from #61.

---

## 8. Notification state lifecycle

### 8.1 Existing states mapped to required concepts [Verified]

Existing `NOTIFICATION_STATUSES` in `domain/notification.types.ts`:

| Existing status | Issue concept | Meaning | Terminal? |
|---|---|---|---|
| `pending` | `PENDING` | Notification row created, no delivery attempt completed yet. | No |
| `failed` | Retry pending | A delivery attempt failed with a retryable error and a wait-queue retry is scheduled/being reconciled. | No |
| `sent` | `DELIVERED` | Provider accepted the notification; `sent_at`, `providerMessageId` stored in attempt. | Yes |
| `undelivered` | `UNDELIVERED` | Permanent failure or all retry attempts exhausted. | Yes |

- There is no `processing` status today. **[Proposed]** do not add one: the row remains `pending`/`failed` while an attempt is in flight; the row lock prevents concurrent processing, and an unacknowledged message is redelivered if the worker crashes. Adding `processing` would require new state recovery/lease logic and duplicate the existing status concept. This is a decision to confirm during implementation review.
- Do not rename `sent` to `delivered`; existing API query contracts use `NotificationStatus` with `sent`. Document the mapping in the worker plan/ADR. (If product insists on literal `DELIVERED`/`PROCESSING` names, that is a separate contract/migration decision.)

### 8.2 Lifecycle transitions

```text
[worker creates row]
        |
        v
     pending (attempts = 0)
        |
        +-- initial attempt (attempt 1) succeeds ----------------> sent (terminal)
        |
        +-- initial attempt fails (retryable, attempts < 4) ---> failed (attempts = 1) -> wait queue 1
        |
        +-- initial attempt fails (permanent) ------------------> undelivered (attempts = 1, terminal)
        |
   failed (attempts = 1)
        +-- retry 1 (attempt 2) succeeds -------------------------> sent (terminal)
        +-- retry 1 fails (retryable) ---------------------------> failed (attempts = 2) -> wait queue 2
        +-- retry 1 fails (permanent) ----------------------------> undelivered (terminal)
        |
   failed (attempts = 2)
        +-- retry 2 (attempt 3) succeeds -------------------------> sent (terminal)
        +-- retry 2 fails (retryable) ---------------------------> failed (attempts = 3) -> wait queue 3
        +-- retry 2 fails (permanent) ----------------------------> undelivered (terminal)
        |
   failed (attempts = 3)
        +-- retry 3 (attempt 4) succeeds -------------------------> sent (terminal)
        +-- retry 3 fails (retryable) ----------------------------> undelivered (attempts = 4, terminal)
        +-- retry 3 fails (permanent) ----------------------------> undelivered (attempts = 4, terminal)
```

- `sent` and `undelivered` are terminal and must never be overwritten by stale retries or duplicate messages.
- Each channel has its own row (`sms`, `push`). A retry message for an event processes only non-terminal rows. If one channel is `sent` and another `failed`, the retry updates only the failed channel's row. Existing `PaymentNotificationService` behavior ("retry only failed channels") is preserved.
- The component that creates the row: `notifications-worker` when it first processes a valid notification event (or if preferred, a small create step in worker before delivery). It is not created in the payment transaction, preserving outbox decoupling.
- When eligibility starts: the row is eligible for delivery immediately when created/loaded and the message is consumed.
- Attempt start/finish: inside the locked transaction; attempt is appended to `notification_attempts` only after the channel result is known (see section 9 for crash semantics).
- Status update: `recordAttempt` updates status/attempts/timestamps atomically with insertion of the attempt row.
- Successful delivery: `status = 'sent'`, `sent_at = deliveredAt`, `providerMessageId` in attempt, no retry message.
- Exhaustion/permanent: `status = 'undelivered'`, no retry message, original message ACKed after commit.
- Duplicate message: handled by DB row state and locked attempt checks; never creates a second notification row for the same `(messageId, channel)` and never resends after terminal state.
- Worker crash: unacked message is redelivered on reconnect. If the provider call happened but DB update did not commit, the delivery can be attempted again (at-least-once); if DB update committed before ACK, redelivery reconciles without another provider call.

---

## 9. Idempotency and crash recovery

### 9.1 Notification identity and database guards [Verified + Proposed]

- Authoritative notification identity: `notifications.notifications.id` (UUID); logical event identity: `(message_id, channel)` with existing unique index `notifications_message_channel_uq` (partial unique on `message_id, channel WHERE message_id IS NOT NULL`).
- Existing attempt uniqueness: `(notification_id, attempt_number)` unique index `notification_attempts_notification_attempt_uq`; attempt numbers are positive.
- Existing checks: channel in `sms|email|push`, status in `pending|sent|failed|undelivered`, attempts >= 0, attempt number > 0, attempt status in `sent|failed`.
- Proposed repository guards (no schema migration needed):
  - `recordAttempt` inside a transaction locks the notification row with `SELECT ... FOR UPDATE`, verifies current status is not terminal (`sent`/`undelivered`), verifies the insert attempt number is `existing.attempts + 1`, then inserts and updates. If terminal or attempt number mismatch, do not overwrite; return current record or a conflict/no-op result so the worker ACKs/skips safely.
  - Attempt number is computed from the locked row, never trusted from a client/header, so two concurrent deliveries cannot insert the same `(notification_id, attempt_number)`.
  - Creation uses insert with unique `(message_id, channel)`; on unique conflict `DrizzleNotificationRepository` maps PostgreSQL `23505` to `ConflictDomainError` (`NOTIFICATION_CONFLICT`). Worker catches conflict and reloads the existing row (existing `PaymentNotificationService.createNotification` already follows this pattern).
- Concurrent processing:
  - Different notification rows/channels can process in parallel (prefetch > 1).
  - Same notification row is serialized by the `FOR UPDATE` lock. **[Proposed]** hold the transaction/lock across the provider call and attempt persist. This is simple and prevents duplicate concurrent sends; the trade-off is a database transaction held for the provider call duration on one row. Acceptable for the stub/local provider and bounded by worker prefetch; for a slow real provider later, introduce a lease/processing token. Document this trade-off.
  - A duplicate message that arrives after the first finishes sees terminal state and is ACKed with no provider call.
- Stale retry protection:
  - Terminal check before each attempt ensures a late retry cannot change `sent` to `undelivered` or increment attempts.
  - Attempt number check ensures stale/duplicate retry messages cannot create a new attempt beyond persisted state.

### 9.2 Why not reuse `processed_messages` as-is

- Existing `PaymentNotificationConsumer` passes `deduplicationStore: PROCESSED_MESSAGE_STORE`. That stores `(consumer_name, message_id)` once; while a retry is pending, the message is retried with the **same `messageId`**. If the worker marked `(notifications-worker, messageId)` processed after scheduling the first wait-queue retry, the retry message returning with the same `messageId` would be skipped as a duplicate. If the handler throws to roll back the dedup row (as today), the ACK/retry control is delegated to generic transport retry, which does not fit explicit stage wait queues and permanent failure handling.
- **[Proposed]** The notification worker consumer does **not** use `PROCESSED_MESSAGE_STORE`; notification rows and attempt rows are the idempotency authority. `messaging.processed_messages` remains for other consumers (for example future consumers that need atomic dedup) and needs no schema change. The worker still uses the transport's envelope validation and manual ACK.
- If a reviewer prefers to keep `processed_messages`, the dedup key must include the retry stage or dedup must only record terminal completion; this adds complexity without benefit because notification rows already have a unique key and terminal state. The plan recommends DB-row authority.

### 9.3 Acknowledgement strategy

| Outcome | DB action | Wait-queue action | ACK strategy |
|---|---|---|---|
| Success | Commit attempt `sent`, `status='sent'`, `sent_at` | None | ACK original after commit |
| Retryable failure, attempts < 4 | Commit attempt `failed`, `status='failed'`, attempts increment | Publish stage `attempts` wait-queue message with publisher confirm | ACK original only after wait-queue publish confirm |
| Retryable failure, attempts = 4 | Commit attempt `failed`, `status='undelivered'`, attempts = 4 | None | ACK original after commit |
| Permanent failure | Commit attempt `failed`, `status='undelivered'` | None | ACK original after commit |
| Stale/duplicate message, terminal row | No state change (or reconciliation only) | None | ACK |
| Retryable failure, wait-queue publish fails | Attempt already committed as `failed` | Publish not confirmed | **Do not ACK**; rethrow/requeue or let consumer channel close. On redelivery, DB state `attempts` already advanced, so reconciliation schedules the next retry without calling SMS again. Generic transport retry bounds infrastructure retry; if that fails, existing path routes to DLQ; never silently lose the unacked message. |
| DB unavailable / persistence fails | No state change committed | None | Do not ACK; handler throws; bounded transport retry/DLQ; no provider call if state cannot be loaded |
| Malformed/invalid message | None | None | `nack(msg, false, false)` -> `notification.payment.dlq` (existing consumer behavior) |
| Worker crash during provider call | Attempt not committed | None | Message unacked; redelivered after reconnect -> retry (possible duplicate SMS; see 9.5) |
| Worker crash after DB commit before ACK | Attempt committed | Wait queue publish may or may not have happened | Redelivered message sees persisted state and reconciles; no second provider call for committed attempt; possible duplicate wait-queue message safe by DB check |
| Worker crash after wait publish before ACK | Attempt committed; wait message exists | Wait message exists | Original redelivered; stale reconciliation may publish duplicate stage message; duplicate wait message is handled idempotently by DB check |

Publisher confirms:
- `RabbitMqClient.sendToQueueWithConfirm` uses the confirm channel. The worker must await the confirm before ACKing the original main message.
- Publish-then-ACK has a duplicate-publication window if the process crashes after confirm but before ACK. This is accepted under at-least-once semantics; the DB expected-attempt check makes the duplicate wait-queue message a no-op (or at most a duplicate schedule, which the next stage check absorbs).

### 9.4 Avoid losing notifications

- Payment events remain in the transactional outbox until RabbitMQ publish succeeds (ADR 0004); API does not call notification delivery directly.
- Notification state is in PostgreSQL before retry scheduling; a broker outage after commit only delays retry scheduling/redelivery.
- Worker only ACKs after required DB state and (when applicable) wait-queue confirm are done.
- Malformed or exhausted transport messages go to the existing `notification.payment.dlq` (durable) rather than being dropped; operators can inspect/replay.

### 9.5 SMS duplicate protection and exactly-once limit

- The current `StubSmsChannelAdapter` has no provider-side idempotency key. `SmsNotificationRequest` has optional `metadata`; **[Proposed]** pass `{ notificationId, attemptNumber, idempotencyKey: `${notificationId}:${attemptNumber}` }` in request metadata and add optional `idempotencyKey` to the provider request contract if a real provider later supports it. The stub can record requests for assertions but does not deduplicate provider-side sends.
- At-least-once is the real guarantee: if the provider accepts the SMS and the worker crashes before committing `sent`, RabbitMQ redelivers the unacknowledged message and the worker sends again. Terminal-state checks prevent duplicates after `sent` is persisted and in normal duplicate delivery cases, but **exactly-once SMS delivery cannot be guaranteed without provider idempotency support**.
- Smallest mitigation: pass stable `notificationId` + `attemptNumber` as idempotency metadata; keep one row per `(messageId, channel)`; never resend when terminal; document the crash window. Do not claim exactly-once.

---

## 10. Payment-state isolation

### 10.1 Design proof [Proposed, based on verified boundaries]

- Worker dependencies: `@repo/contracts` (types only), `@repo/shared-kernel`, `@repo/notifications`, `@repo/messaging`, `@repo/database`. It does **not** import `apps/api` modules, `BillerOutcomeHandler`, `CreatePaymentService`, wallet adapters, ledger ports, or any payments/wallets/biller-integration symbols.
- Worker writes only `notifications.notifications`, `notifications.notification_attempts` (and reads PostgreSQL health). It must not insert/update/delete `payments.*`, `wallet.*`, `audit.*`, `messaging.outbox_messages`, `biller_catalog.*`, or call biller HTTP adapters.
- Delivery failure handling is local to worker: no payment outcome call, no hold release, no refund, no capture, no re-query scheduling, no biller request.
- API keeps the outbox relay and payment modules. Only payment outcome paths can transition payment status; the worker is not wired into `AppModule`.
- Optional hardening **[Assumption]**: run the worker with a database role granted only notifications schema access (and SELECT on needed tables). Compose currently uses the single `postgres` user; introducing a restricted role is a deployment/security decision, not required for functional tests.

### 10.2 Mandatory acceptance test [Proposed]

An integration test (real PostgreSQL + RabbitMQ, using existing API payment happy path or equivalent fixture) will:

1. Complete a payment to `COMPLETED` through the normal API flow (or use the existing happy-path setup with automated ElectroCo mock and `AppModule`).
2. Snapshot payment row, payment history, wallet balances (`wallet.ledger_entries` for the customer wallet), holds, ledger transaction entries, audit rows, outbox rows, and mock biller request count after `COMPLETED`.
3. Configure the SMS stub to fail all retries (retryable mode) with short test delays; run the separate worker application (or start it as an independent Nest app/process) against the same DB and broker.
4. Wait until the notification row becomes `undelivered` after 4 attempts (and confirm no fifth attempt).
5. Assert the payment remains `COMPLETED`, no `FAILED`/`REFUNDED` row or history transition exists, wallet/ledger/audit/outbox rows and balances are unchanged from the snapshot, no refund/release entries exist, and the mock biller received no extra payment request.
6. Assert only `notifications.notifications`/`notification_attempts` changed (`undelivered`, attempts = 4, four failed attempts).

This test must be a real worker test, not only a unit mock. If the worker is started as a separate Nest context in the same Vitest process for speed, a separate-process check is also required in the operational/Compose verification (section 14); or run the worker Nest app in a child process/container to prove independence. The issue asks that the API and worker run as separate processes; include a separate-process smoke check in the test plan or manual Compose verification.

---

## 11. Database impact

### 11.1 Existing schema [Verified]

`apps/api/src/modules/notifications/infrastructure/notifications.schema.ts`:

`notifications.notifications`:

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | `uuid` PK default random | Authoritative notification ID |
| `recipient_id` | `text` not null | Logical account reference; no FK on purpose |
| `payment_id` | `uuid` nullable | Logical payment reference; no FK on purpose |
| `event_type` | `varchar(200)` not null | `payment.completed`, `payment.failed`, `payment.unknown` |
| `message_id` | `text` nullable | Outbox envelope `messageId` |
| `template_code` | `varchar(100)` not null | e.g. `PAYMENT_COMPLETED_SMS` |
| `channel` | `varchar(16)` not null | check `sms/email/push` |
| `title`, `message` | `text` not null | Rendered content |
| `params` | `jsonb` not null default `{}` | Safe template params |
| `status` | `varchar(24)` not null default `pending` | check `pending/sent/failed/undelivered` |
| `attempts` | `integer` not null default 0 | Total completed attempts; check `>= 0` |
| `last_attempt_at` | timestamptz nullable | Last attempt timestamp |
| `sent_at` | timestamptz nullable | Delivered timestamp (on `sent`) |
| `created_at`, `updated_at` | timestamptz not null default now | Auditing |

Indexes/constraints:
- `notifications_recipient_id_idx` (`recipient_id`)
- `notifications_payment_id_idx` (`payment_id`)
- `notifications_status_idx` (`status`)
- `notifications_event_type_idx` (`event_type`)
- unique `notifications_message_channel_uq` on `(message_id, channel) WHERE message_id IS NOT NULL`
- checks for channel, status, attempts non-negative.

`notifications.notification_attempts`:

| Column | Type / constraint | Notes |
|---|---|---|
| `id` | `uuid` PK | Attempt ID |
| `notification_id` | `uuid` not null FK -> notifications.id `ON DELETE CASCADE` | Parent |
| `attempt_number` | `integer` not null, check `> 0` | 1-based attempt number |
| `channel` | `varchar(16)` not null, check | same channel check |
| `status` | `varchar(16)` not null, check `sent/failed` | Append-only outcome |
| `provider_message_id` | `text` nullable | Provider reference on success |
| `error_code` | `varchar(64)` nullable | Safe classification code |
| `error_message` | `text` nullable | Sanitized short message |
| `attempted_at` | timestamptz not null default now | Attempt timestamp |

Indexes/constraints:
- unique `notification_attempts_notification_attempt_uq` on `(notification_id, attempt_number)`
- `notification_attempts_notification_id_idx` on `(notification_id)`
- FK cascade; checks for attempt number, channel, status.

### 11.2 Proposed database changes [Proposed]

**[Proposed]** No schema migration is required for Issue #72 if the existing tables are used as follows:

- `attempts` + unique `(notification_id, attempt_number)` provide accurate attempt counting and concurrency protection.
- `status` supports `pending`, `failed`, `sent` (= DELIVERED), `undelivered` (= UNDELIVERED).
- Failure reason and provider reference are already persisted in `notification_attempts.error_code`, `error_message`, `provider_message_id`; latest attempt is queryable by `attempt_number`.
- Existing top-level indexes cover status/payment/recipient/event type; retry scheduling uses wait queues rather than a DB polling index.

Optional additions that are **not required** unless review wants direct notification-row diagnostics:
- `last_error_code varchar(64)` / `failure_reason text` on `notifications.notifications` to avoid joining attempts for the latest failure. If added, make them nullable and update check/migration with `pnpm --filter api db:generate`; do not edit applied migrations. **[Assumption]** Review will decide whether this is needed; default plan keeps schema unchanged.
- A status/concurrency guard is implemented in `DrizzleNotificationRepository.recordAttempt` (row lock + terminal check) without a schema change.
- If a `processing` state is later required, it needs a migration and lease/recovery design; not part of this plan (see section 18).

### 11.3 Migration and schema ownership note [Proposed]

If notification schema/repository move to `packages/notifications`, the single canonical Drizzle schema must stay discoverable by `apps/api/drizzle.config.ts` and protected by the architecture boundary test. Options to decide during implementation:
1. Keep a thin `apps/api/src/modules/notifications/infrastructure/notifications.schema.ts` that re-exports the tables from `@repo/notifications` (preferred if Drizzle Kit resolves workspace package exports correctly; verify before `db:generate`), and keep `drizzle.config.ts` glob unchanged.
2. Move the schema file into a shared package path and update `drizzle.config.ts` plus `apps/api/test/architecture-boundaries.spec.ts` to include that path, carefully verifying no table drops are generated. AGENT.md warns to confirm schema discovery before generating migrations.

No schema change is expected, so the implementation should not generate a migration unless review approves optional columns. All existing migrations remain untouched.

---

## 12. Docker Compose changes

### 12.1 Plan (do not edit Compose during planning) [Proposed]

Add a `notifications-worker` service to `docker-compose.yaml` and a Dockerfile for the worker, following the existing per-app Dockerfile convention (`apps/api/Dockerfile`, `apps/mock-billers/Dockerfile`).

Expected Compose structure:

```yaml
notifications-worker:
  build:
    context: .
    dockerfile: apps/notifications-worker/Dockerfile
  environment:
    DATABASE_URL: postgres://postgres:dev@db:5432/paylink
    RABBITMQ_URL: amqp://paylink:dev@rabbitmq:5672
    NOTIFICATIONS_WORKER_PORT: "3001"
    NOTIFICATIONS_SMS_ALWAYS_FAIL: ${NOTIFICATIONS_SMS_ALWAYS_FAIL:-false}
    NOTIFICATIONS_SMS_FAILURE_MODE: ${NOTIFICATIONS_SMS_FAILURE_MODE:-retryable}
    NOTIFICATIONS_RETRY_DELAYS_MS: ${NOTIFICATIONS_RETRY_DELAYS_MS:-60000,300000,900000}
  # Optional: env_file: ./apps/notifications-worker/.env, if created and documented
  depends_on:
    db:
      condition: service_healthy
    rabbitmq:
      condition: service_healthy
    migrate:
      condition: service_completed_successfully
  healthcheck:
    test:
      - CMD
      - node
      - -e
      - "fetch('http://127.0.0.1:3001/health').then((r)=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
    interval: 5s
    timeout: 5s
    retries: 10
    start_period: 10s
  restart: unless-stopped
```

Implementation notes:
- Use internal Compose hostnames `db:5432` and `rabbitmq:5672`; never `localhost` or an external host.
- `depends_on` is not readiness proof by itself: rely on `db`/`rabbitmq` healthchecks, `migrate` completion, worker's own `RabbitMqClient` reconnect/backoff, worker startup subscription retry, and worker healthcheck.
- Worker does not need `mock-billers`; it only needs database, RabbitMQ, and notification config. It does not need JWT secrets.
- No host port mapping is required for the worker; healthcheck runs inside the container. If an operator wants direct health access, expose `3001` only on localhost or leave internal.
- Worker Dockerfile **[Proposed]**:
  - `FROM node:24-slim`, pnpm via corepack (match API Dockerfile), `WORKDIR /app`.
  - Copy root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `turbo.json`, plus `apps/notifications-worker/package.json` and workspace package manifests (`packages/contracts`, `packages/shared-kernel`, `packages/config`, `packages/notifications`, `packages/messaging`, `packages/database` as created).
  - `RUN pnpm install --frozen-lockfile`.
  - Copy `packages` and `apps/notifications-worker`.
  - Build workspace dependencies and worker: `pnpm --filter @repo/shared-kernel build && pnpm --filter @repo/contracts build && ... && pnpm --filter notifications-worker build` (ensure package build order).
  - `WORKDIR /app/apps/notifications-worker`; `CMD ["node", "dist/main.js"]` (or `dist/main` matching ESM output).
  - Do not copy `apps/api` runtime into the worker image. If `@repo/notifications` needs generated/build artifacts, include package dist.
- Compose volume `rabbitmq-data` persists wait queues/messages across broker restarts; wait queues are durable.
- API service:
  - Remove notification consumer from API composition (`NotificationsModule` no longer registers `PaymentNotificationConsumer`), so only the worker consumes `notification.payment`.
  - API can continue to import shared notification types from `@repo/notifications`; API build must build new packages first.
  - No change to API ports/dependencies expected.
- Update `README.md` Docker Compose service list/table and `docs/design` diagrams during implementation (not in this planning-only step). `docs/openapi.json` is unaffected because worker has no public API endpoints; if adding an admin health route outside API, update separately only if needed.

---

## 13. Integration-test design

Use real PostgreSQL and RabbitMQ only; do not replace wait-queue behavior with mocked method calls in the main integration tests. Existing helpers use Testcontainers (`postgres:18-alpine`, `rabbitmq:4-management-alpine`); reuse them by extracting them to a shared test-support package or by worker-local copies if extraction is declined. Run workers with short retry delays via env (e.g. `NOTIFICATIONS_RETRY_DELAYS_MS=100,200,300` / `NOTIFICATIONS_PREFETCH=1`) and wait with polling helpers, not fixed sleeps.

### A. Retry behavior tests (real RabbitMQ + real PostgreSQL + worker + SMS stub)

- Start worker app with real DB/broker and a stub SMS channel configured to fail retryably for all attempts.
- Publish one `payment.completed` envelope (or publish via API/outbox) to `paylink.events`.
- Assert:
  - initial SMS delivery attempt is called once;
  - message enters stage 1 wait queue `notification.payment.wait.1.<delay1>`;
  - after TTL, retry attempt 1 (attempt row 2) runs;
  - retry attempt 2 (attempt row 3) runs;
  - retry attempt 3 (attempt row 4) runs;
  - after retry 3 failure, notification is `undelivered`, `attempts = 4`, four failed attempt rows with numbers 1,2,3,4;
  - no fifth delivery attempt and no more wait-queue messages;
  - header `x-notification-retry-count` matches stage and attempt metadata survives wait-queue TTL round trips;
  - wait queues are empty after exhaustion.
- Repeat with a pattern where retry 1 succeeds: notification becomes `sent`, attempts = 2, no wait queue published after success.
- Verify permanent failure (SMS stub permanent mode): 1 attempt, status `undelivered`, no wait queue publish.

### B. Successful delivery tests

- SMS success on initial attempt -> `sent`, `sent_at` set, `providerMessageId` in `notification_attempts`, `attempts = 1`; no wait-queue message is produced.
- Duplicate delivery of the same envelope/messageId after `sent` -> no new SMS attempt, no status change (`sent` stays), only one notification row per channel, attempts stay 1.
- If push channel succeeds while SMS fails, push stays `sent` and only SMS retries; SMS success at retry N -> both terminal, no further retries.

### C. Permanent failure tests

- Stub permanent failure code -> notification `undelivered` on attempt 1, safe `error_code`/sanitized `error_message` persisted, no wait queue message, no payment/wallet changes.
- Unknown error handling tests at unit level according to section 7.3 decision.
- Invalid recipient/payload before send -> no provider call, safe failure/undelivered or DLQ for invalid message as appropriate.

### D. Payment-state isolation tests (mandatory)

- Use the existing real payment happy path (`apps/api/test/payment-happy-path.e2e-spec.ts` pattern: `AppModule`, real PostgreSQL, ElectroCo mock, `TokenService`, wallet setup) to reach `COMPLETED` and produce the outbox `payment.completed` event.
- Start/connect the notifications worker (separate Nest app or separate process) with real broker/DB and SMS retryable failure.
- Wait for retry exhaustion and `undelivered`.
- Assert snapshots unchanged: payment status `COMPLETED`, payment version/history unchanged, wallet `AVAILABLE`/`HELD`/ledger entries unchanged, holds remain captured/released as after completion, no refund/release ledger entries, audit/outbox row counts unchanged (except notification-related tables), mock biller request log has no extra pay request, no `BillerOutcomeHandler` invocation observed by worker. Only `notifications.notifications` (`undelivered`, attempts 4) and `notification_attempts` rows changed.
- Run an equivalent test for `FAILED`/`REFUNDED` payment if helpful as regression; at minimum, prove `COMPLETED` stays `COMPLETED`.

### E. RabbitMQ integration tests (real broker, no mocked wait queue)

- Assert worker consumes from configured main queue `notification.payment` with manual ACK; `notification.payment` has expected consumer count.
- Assert wait queue declarations have exact arguments: durable, `x-message-ttl`, dead-letter exchange `''`, dead-letter routing key `notification.payment`.
- Publish a raw retry message with header `x-notification-retry-count` to each wait queue directly or let worker route; wait for TTL expiration and observe redelivery to `notification.payment` and worker processing.
- Verify headers (`x-notification-retry-count`, `messageId`, `type`, content type) survive TTL/DLX round trip.
- Verify exhausted message is ACKed and not left unacked/requeued; verify malformed envelope goes to `notification.payment.dlq` with `requeue=false` behavior.
- Verify duplicate delivery: publish same envelope twice before/after retries, including concurrent duplicate deliveries; assert no duplicate notification rows, no duplicate provider attempts beyond persisted state, no overwrite of `sent`.
- Verify worker reconnect/resubscribe after broker/channel disconnect where supported; at minimum test startup while broker is briefly unavailable and subscription recovery.

### F. PostgreSQL integration tests (real database)

- Reuse/adapt `apps/api/test/notifications.e2e-spec.ts`: repository create/attempt persistence, unique `(notification_id, attempt_number)`, FK cascade, check constraints.
- Add tests for `recordAttempt` guard: cannot update `sent`/`undelivered`; duplicate/concurrent attempt numbers conflict; notification row status/attempts/timestamps exact after 4 retries.
- Verify failure reason persisted safely (`error_code`, bounded `error_message`), provider reference on sent (`provider_message_id`), `sent_at`.
- Verify duplicate processing protection and payment row remains `COMPLETED` in a combined test.

### G. Worker application tests (unit, separate from DB/Rabbit integration)

- `main`/module startup wiring with mocked ports: consumer subscribes to `QUEUES.notification`, prefetch, payload validation, graceful shutdown cancels subscription and waits for in-flight.
- Config validation: requires `DATABASE_URL`/`RABBITMQ_URL`, parses exactly 3 retry delays, defaults, invalid delay/count rejection, no secrets logged.
- Unit tests for delivery decision algorithm with fake repository/channel/publisher/clock: initial + 3 retries, permanent bypass, exhaustion at 4, retry delay/stage selection, header validation, stale/duplicate reconciliation, terminal guard, publish-confirm failure path, throw vs result classification.
- Worker health endpoint returns healthy/503 based on database/messaging health mocks.
- Invalid message handling: malformed envelope/header rejected to DLQ without provider call.
- Reconnection/resubscribe behavior using fake consumer/client.

### H. Regression tests

- Keep API tests passing: architecture boundaries, outbox e2e, idempotent consumer, message consumer unit tests, payment happy path, timeout, refusal e2e, OpenAPI check.
- Update existing notification tests moved to worker/package:
  - `payment-notification.service.spec.ts`: update retry expectation from 3 total attempts to 4 total attempts; add permanent/retryable cases.
  - `payment-notifications.e2e-spec.ts`: move to worker e2e or adapt to start worker; no longer start notification consumer inside API `AppModule`.
  - `notifications.e2e-spec.ts`: adapt imports to `@repo/notifications`/worker; ensure DB migration path still applies existing migrations.
- CI: extend `.github/workflows/ci.yml` to run worker package lint/typecheck/unit tests if feasible without Docker; keep integration/Compose verification documented as local/CI-if-Docker. Do not weaken existing checks.

---

## 14. Operational verification

### 14.1 Procedure (to run after implementation) [Proposed]

Prerequisites: Docker and Docker Compose; `.env`/`apps/api/.env` as documented in README; run from repository root.

1. Build and start all services:
   ```sh
   docker compose up --build -d
   ```
2. Confirm separate processes/containers and health:
   ```sh
   docker compose ps
   docker compose logs --tail=100 api
   docker compose logs --tail=100 notifications-worker
   ```
   Expected: `api`, `notifications-worker`, `db`, `rabbitmq` healthy/running; `migrate` exited 0; worker log says connected to RabbitMQ and subscribed to `notification.payment`.
3. Inspect RabbitMQ topology (management UI at `http://localhost:15672` with `paylink`/`dev`, or CLI):
   ```sh
   docker compose exec rabbitmq rabbitmqctl list_queues name messages consumers
   docker compose exec rabbitmq rabbitmqctl list_exchanges name type
   ```
   Expected: durable `paylink.events` topic, `notification.payment` with one consumer (`notifications-worker`) and wait queues `notification.payment.wait.1.<delay>`, `.wait.2.<delay>`, `.wait.3.<delay>` declared; `notification.payment.dlq` exists.
4. Enable deterministic SMS failure for verification (for example set `NOTIFICATIONS_SMS_ALWAYS_FAIL=true` and `NOTIFICATIONS_SMS_FAILURE_MODE=retryable` in the worker environment or Compose override; restart worker), with short delays allowed for test runs.
5. Complete a payment:
   - Use the existing API flow with mock-billers (for example create an ElectroCo payment through `POST /v1/payments` with customer token and `Idempotency-Key`, as in existing happy-path e2e/README), or use the existing mock control API to set a biller scenario and pay through the API. Ensure the payment reaches `COMPLETED`.
6. Observe worker logs:
   - `notification.received` for the event;
   - `notification.attempt.started` for attempt 1;
   - `notification.delivery_failed` with `retryable=true`;
   - `notification.retry_scheduled` for stage 1, then 2, then 3;
   - `notification.retry_exhausted` / `notification.undelivered` after attempt 4.
7. Verify wait-queue behavior during the run:
   - Before TTL expires, messages count > 0 in the relevant wait queue; after TTL, messages return to `notification.payment`; after exhaustion, all wait queues have 0 messages and no consumer remains stuck.
8. Verify database:
   ```sh
   docker compose exec db psql -U postgres -d paylink -c \
     "SELECT id, status, attempts, sent_at FROM notifications.notifications ORDER BY created_at DESC LIMIT 5;"
   docker compose exec db psql -U postgres -d paylink -c \
     "SELECT n.id, a.attempt_number, a.status, a.error_code, a.provider_message_id
      FROM notifications.notification_attempts a
      JOIN notifications.notifications n ON n.id = a.notification_id
      ORDER BY a.attempted_at DESC LIMIT 10;"
   ```
   Expected: SMS notification `status = 'undelivered'`, `attempts = 4`, four failed attempt rows; one row per active channel.
9. Verify payment isolation:
   ```sh
   docker compose exec db psql -U postgres -d paylink -c \
     "SELECT reference, status, version, failure_code, failure_reason
      FROM payments.payments ORDER BY created_at DESC LIMIT 5;"
   ```
   Expected: target payment remains `COMPLETED`; no new failure/refund; wallet balances and ledger entries unchanged from the completed snapshot; no extra biller request in mock logs.
10. Verify API/worker separation:
    - API server logs do not show notification delivery attempt logs; worker logs do.
    - `docker compose exec notifications-worker ps -ef` and `docker compose exec api ps -ef` show separate Node processes/containers.
    - Stop only `api` (`docker compose stop api`); worker stays running and can still consume queued events/health-check. (Run this in a disposable/dev environment.)
11. Verify graceful shutdown/reconnect:
    - `docker compose stop notifications-worker` while a retry wait message is pending; start it again; confirm pending messages are consumed and retries continue without losing the notification. Restart RabbitMQ/worker in a disposable environment and confirm reconnect logs/subscription recovery.
12. Verify DLQ path: publish/handle an invalid message (or test in integration suite); confirm `notification.payment.dlq` receives it and no notification row is created.
13. Clean up:
    ```sh
    docker compose down
    # use `docker compose down -v` only when intentionally resetting volumes
    ```

### 14.2 Expected outcome

The API and worker run as separate containers. The worker consumes from RabbitMQ, calls the SMS stub, routes retryable failures through actual TTL wait queues, exhausts after 3 retries plus the initial attempt, marks the notification `undelivered`, and leaves the `COMPLETED` payment and wallet state unchanged. The check does not rely only on `depends_on`; it uses service healthchecks, connection logs, and observed retry messages.

---

## 15. Observability

### 15.1 Structured logs [Proposed]

Use Nest `Logger` / existing `PaymentNotificationLogger` port with structured context objects. Worker logs at these events:

| Event | Level | Required safe fields |
|---|---|---|
| `notification.message_received` | info | `messageId`, `eventType`, `paymentId`, `reference`, `attemptHeader`, `queue` |
| `notification.attempt_started` | info | `notificationId`, `messageId`, `paymentId`, `reference`, `channel`, `attemptNumber`, `retryNumber` |
| `notification.delivered` | info | `notificationId`, `messageId`, `paymentId`, `channel`, `attemptNumber`, `providerMessageId` |
| `notification.delivery_failed` | warn | `notificationId`, `messageId`, `paymentId`, `channel`, `attemptNumber`, `errorCode`, `retryable` |
| `notification.retry_scheduled` | warn/info | `notificationId`, `messageId`, `channel`, `attemptNumber`, `retryStage`, `delayMs`, `waitQueue` |
| `notification.retry_exhausted` | error | `notificationId`, `messageId`, `channel`, `attempts`, `errorCode` |
| `notification.marked_undelivered` | error | `notificationId`, `messageId`, `paymentId`, `channel`, `attempts`, `reason` (`PERMANENT`/`EXHAUSTED`) |
| `notification.duplicate_skipped` | debug/info | `notificationId`, `messageId`, `channel`, `retryHeader`, `persistedAttempts`, `status` |
| `notification.invalid_message` | warn | `queue`, `reason`, safe envelope identifiers only if validated; no raw payload |
| `notification.provider_error_classified` | debug/warn | `channel`, `errorCode`, `retryable`, classification reason |
| `notification.retry_publish_failed` | error | `messageId`, `notificationId`, `retryStage`, `waitQueue`, safe error code |
| `notification.persistence_failed` | error | `messageId`, `notificationId` (if known), operation, safe error code; no connection string/credentials |
| `notification.consumer.connected` / `.reconnected` / `.subscription_lost` | info/warn | `queue`, `consumerName`, `prefetch` |
| `notification.persistence_retry` (generic) | warn | `messageId`, transport retry count if applicable |

Never log:
- phone numbers, recipient contact data (when added later), credentials, AMQP URL with password, DATABASE_URL, JWT/secrets;
- full provider request/response payloads or raw provider error bodies;
- SMS message body (template content can contain payment reference/amount; keep logs to IDs/status).

### 15.2 Correlation identifiers and tracing

- Include `messageId` (from outbox envelope), `notificationId`, `paymentId`, and `reference` where the validated payload has them.
- If `@nestjs/observe` is reused in the worker (`serviceId: 'notifications-worker'`), existing automatic structured logging/traces for jobs can continue; ensure no extra monitoring stack is added. **[Assumption]** Verify Observe works without HTTP requests; if not, use Nest Logger only for this issue.
- RabbitMQ message properties preserve `messageId`, `type`, `contentType`; worker logs them in consumer context.

### 15.3 Metrics and queue health

- Existing stack has no SMS-specific metrics. Do not introduce Prometheus/Grafana or a new monitoring stack in this issue.
- Reuse existing health endpoints:
  - Worker `GET /health` checks DB and RabbitMQ (same shape as API) and can add `checks.worker`/`consumer` state if implemented; returns 503 when dependencies are unavailable.
  - API `GET /health` remains unchanged.
- Queue depth and consumer counts can be inspected through existing RabbitMQ management UI/CLI (`rabbitmqctl list_queues name messages consumers`) and its management metrics; document these as operational checks.
- Structured logs above provide delivery success/failure, retry count, and undelivered counts; future metrics can be derived from them or Observe if approved. If custom counters are desired, add them only through existing Observe capability after verification.

---

## 16. File impact analysis

### 16.1 Existing files expected to change [Proposed]

| Path | Expected change |
|---|---|
| `packages/contracts/src/types.ts` / `index.ts` | Optional: export notification-safe constants/types if shared across packages (for example `x-notification-retry-count` header name, queue naming? prefer `@repo/notifications` for notification-specific constants). No breaking contract changes; keep `PaymentCompleted/Failed/Unknown` additive-compatible. |
| `apps/api/src/modules/notifications/**` | Move domain/application/persistence/stub code to `@repo/notifications`; keep/re-export compatibility files under API paths as needed for migrations/read types; remove `PaymentNotificationConsumer` registration; update imports/tests. |
| `apps/api/src/modules/notifications/notifications.module.ts` | Stop providing `PaymentNotificationConsumer` (and delivery runtime if fully moved); keep whatever API needs for typed read models/tests. |
| `apps/api/src/app.module.ts` | Keep/import slim notifications module only if API needs it; do not run notification worker consumer in API. Build deps must include new packages. |
| `apps/api/src/modules/payments/application/payment-query.port.ts` | Import `NotificationChannel`/`NotificationStatus` from shared package or keep API compatibility re-export. |
| `apps/api/src/messaging/**` | Extract reusable messaging code to `@repo/messaging`; API re-exports public tokens/adapters or updates imports. Update topology helpers for notification wait queues if shared. |
| `apps/api/src/database/**`, `apps/api/src/config/{database,rabbitmq}.config.ts` | Extract to shared `@repo/database`/`@repo/messaging` or keep API re-exports; ensure config validation works in both apps. |
| `apps/api/src/modules/outbox/**` | No behavior change expected; messaging imports may change. Do not alter outbox publishing guarantee. |
| `apps/api/test/payment-notifications.e2e-spec.ts` | Move/adapt to worker e2e; no longer start notifications consumer inside API; keep coverage for event → notification outcome. |
| `apps/api/test/notifications.e2e-spec.ts` | Adapt imports to shared package/worker; keep repository/DB tests. |
| `apps/api/src/modules/notifications/application/payment-notification.service.spec.ts` | Update retry expectation to initial + 3 retries (4 attempts); add retryable/permanent/classification tests; move/import from package. |
| `apps/api/src/modules/notifications/infrastructure/stub-channels.spec.ts` | Update stub failure expectations/classification (`retryable`) and new permanent mode. |
| `apps/api/src/modules/notifications/infrastructure/notifications-options.spec.ts` | Update options parsing for failure mode if added. |
| `apps/api/test/helpers/{postgres,rabbitmq}-testcontainer.ts` | Extract shared test support package (or share with worker) to reuse real PostgreSQL/RabbitMQ harness. |
| `apps/api/test/architecture-boundaries.spec.ts` | Update only if schema/package discovery paths change; keep rules strict. |
| `apps/api/drizzle.config.ts` | Update only if schema moves outside `apps/api/src/modules`; verify no table drops before generating migrations. |
| `apps/api/Dockerfile` | Update if new shared packages must be copied/built before API build (workspace manifests + package copies). |
| `docker-compose.yaml` | Add `notifications-worker` service, healthcheck, dependencies, env; no API port change. |
| `.env.example` | Document new worker env vars (`NOTIFICATIONS_RETRY_DELAYS_MS`, `NOTIFICATIONS_WORKER_PORT`, `NOTIFICATIONS_SMS_FAILURE_MODE`, etc.). |
| `.github/workflows/ci.yml` | Add new package build/lint/typecheck/unit test commands if appropriate; keep existing checks. |
| `README.md` | Add worker service/port/verification documentation during implementation. |
| `docs/adr/` | Add ADR for notification worker extraction, wait-queue retry topology, attempt counting, error classification, and idempotency decision. |
| `docs/design/` | Add/update Mermaid diagrams for notification pipeline, retry flow, Compose topology, ERD/domain class if schema/flow changes. |
| `docs/prompt-log.md` | Add entry after implementation. |

### 16.2 New files expected [Proposed]

| Path | Purpose |
|---|---|
| `apps/notifications-worker/package.json` | Workspace package/build/test scripts and dependencies |
| `apps/notifications-worker/tsconfig.json`, `tsconfig.build.json`, `nest-cli.json` | TypeScript/Nest build config |
| `apps/notifications-worker/Dockerfile` | Worker image build |
| `apps/notifications-worker/src/main.ts` | Worker entry point/graceful shutdown |
| `apps/notifications-worker/src/app.module.ts`, `worker.module.ts` | Composition root/module wiring |
| `apps/notifications-worker/src/config/worker.config.ts` | Worker env validation |
| `apps/notifications-worker/src/infrastructure/notification-delivery.consumer.ts` | Consumes `notification.payment`, startup/reconnect handling |
| `apps/notifications-worker/src/infrastructure/notification-retry.publisher.ts` | Asserts/publishes wait-queue retry messages with confirms |
| `apps/notifications-worker/src/infrastructure/worker-health.controller.ts` | `/health` readiness endpoint |
| `apps/notifications-worker/src/infrastructure/notification-delivery-logger.ts` | Structured safe logging adapter |
| `apps/notifications-worker/test/*.e2e-spec.ts` | Real PostgreSQL/RabbitMQ tests: retries, success/permanent, isolation, worker operation |
| `apps/notifications-worker/src/**/*.spec.ts` | Unit tests for delivery policy, config, consumer, health |
| `packages/notifications/**` | Shared notification domain/application/persistence/stub code (`@repo/notifications`) |
| `packages/messaging/**` | Shared RabbitMQ client/consumer/topology/envelope validation (`@repo/messaging`) |
| `packages/database/**` | Shared PostgreSQL module/health/config if extracted (`@repo/database`) |
| `packages/test-support/**` | Shared Testcontainers helpers (optional/preferred) |
| New ADR file under `docs/adr/` | Document worker extraction/retry/error/idempotency decisions |
| New/updated diagrams under `docs/design/` | Notification pipeline/retry/Compose Mermaid diagrams |

**No new migration is planned** unless optional notification-row failure columns or a `processing` state are approved after review.

---

## 17. Test plan

### 17.1 Unit tests

- Run location: `apps/notifications-worker/src/**/*.spec.ts` and packages' unit specs; existing `apps/api` specs for messaging/outbox remain.
- Coverage:
  - Attempt counting: attempt 1 initial, attempts 2–4 retries, undelivered at 4, no fifth attempt; step-by-step statuses (`pending` -> `failed` -> ... -> `undelivered`; success -> `sent`).
  - Retry delay selection: three configured delays map to stages 1–3; invalid config rejected.
  - Error classification: retryable vs permanent table; `SMS_STUB_ALWAYS_FAIL` behavior update; unknown code/exception decisions; safe error persistence.
  - Header validation: missing/0/1/2/3/negative/non-numeric/out-of-range.
  - Idempotency: duplicate message after sent no-op; stale retry after sent does not overwrite; duplicate in-progress lock; `recordAttempt` terminal guard; unique conflict handling.
  - Permanent failure bypasses wait queues; retryable failure schedules wait queue and ACKs only after confirm; publish failure does not ACK.
  - Multi-channel behavior: skip sent channel on retry; both fail -> retries; one permanent -> that channel undelivered.
  - Worker startup/config validation/shutdown/health/invalid message logging.
- Existing API unit tests (`pnpm --filter api test`) continue to pass; update notification expectations to 4 total attempts and new `retryable` field.

### 17.2 PostgreSQL integration tests

- Real `postgres:18-alpine` via existing helper/migrations.
- Repository create/unique conflict; attempt inserts/updates/locking; four attempts; terminal guard; failure reason/provider reference; status/index/check constraints; cascade.
- Worker repository decision queries under concurrent transactions (two transactions attempt same notification; one sends, other skips).

### 17.3 RabbitMQ integration tests

- Real `rabbitmq:4-management-alpine`.
- Worker consumes from main queue; wait queue declarations/arguments; TTL expiry redelivery; header preservation; retry stage exhaustion; no fourth retry; DLQ for malformed; duplicate redelivery; publisher confirm failure path; reconnect/resubscribe where supported.
- Do not mock RabbitMQ in the main retry/exhaustion test; use actual TTL waits with short test delays.

### 17.4 Worker application / operational tests

- Separate-process or Nest standalone worker test; startup/consumer registration; graceful shutdown with in-flight message; health endpoint; invalid message; config validation; worker connection/retry behavior.
- Compose smoke/operational verification (section 14) is manual/local or CI-with-Docker where available; record results.

### 17.5 Regression tests and commands

Expected focused commands after implementation (not run now):

```sh
pnpm --filter @repo/contracts build
pnpm --filter @repo/notifications check-types   # if added
pnpm --filter notifications-worker test
pnpm --filter notifications-worker test:e2e    # real Postgres + RabbitMQ; requires Docker
pnpm --filter api test
pnpm --filter api test:e2e -- <focused files>   # payment/outbox regression subset as needed
pnpm --filter api check-types
pnpm --filter notifications-worker check-types
pnpm lint
pnpm build
docker compose config
docker compose up --build
```

Do not weaken existing assertions; update only the tests whose expected retry count/behavior is intentionally changed by Issue #72.

---

## 18. Risks and unresolved questions

### 18.1 Verified facts vs assumptions vs proposals

**Verified facts**
- Payment outcomes enqueue one outbox event per outcome in the payment transaction; outbox relay publishes at-least-once to `paylink.events`; notification rows are created by a consumer, not in the payment transaction.
- Notification schema/statuses/attempts/unique constraints already exist; `NotificationDeliveryResult` has no retryable classification; `NOTIFICATION_MAX_ATTEMPTS = 3` currently means 3 total attempts.
- Existing RabbitMQ topology already uses two TTL wait-queue conventions and `payment.requery` uses 3 TTL wait queues with one consumer.
- API currently runs `PaymentNotificationConsumer`; only API files importing notifications are `AppModule` and a type import in `payment-query.port.ts`.
- Existing tests/helpers provide real PostgreSQL and RabbitMQ Testcontainers.

**Assumptions / decisions still needed**
1. **Retry delay values:** No ADR/product value specifies SMS retry intervals. Proposed `60s, 300s, 900s`; needs approval or a product-provided schedule.
2. **Exactly three retries interpretation:** Confirmed from wording/FR-23 as initial + 3 retries = 4 total attempts. Implementation must intentionally change existing test/behavior from 3 total attempts to 4; confirm this is accepted before coding.
3. **Error classification contract:** Adding `retryable: boolean` to failed `NotificationDeliveryResult` and the default for unknown error codes (proposed permanent/fail-closed for unknown provider codes, retryable for thrown transport exceptions) need approval.
4. **Stub failure mode env name:** Proposed `NOTIFICATIONS_SMS_FAILURE_MODE=retryable|permanent`; confirm naming and whether existing `NOTIFICATIONS_SMS_ALWAYS_FAIL` remains mapped to retryable.
5. **Package extraction scope:** Extracting `@repo/notifications`, `@repo/messaging`, `@repo/database` changes imports and tests across API. Confirm this boundary is acceptable versus a narrower shared package plus worker-local infrastructure copies.
6. **Schema ownership/drizzle discovery:** If `notifications.schema.ts` moves to a package, confirm re-export path for `drizzle.config.ts` and architecture test; no migration is expected unless optional columns/processing state are approved.
7. **Queue binding:** Keeping `notification.payment` bound to `paylink.events` with `#` is minimal; narrowing to `payment.#`/specific keys needs binding cleanup approval.
8. **Push channel behavior:** Plan preserves existing push delivery alongside SMS for the same event and retries failed channels. Confirm Issue #72 does not require removing push or applying a different policy to push.
9. **Notification status naming:** Keep existing `pending|failed|sent|undelivered` (no `processing`; `sent` = DELIVERED). Confirm no external contract requires literal `PROCESSING`/`DELIVERED` names.
10. **Worker DB privilege:** Same `postgres` user in Compose; separate least-privilege role is optional hardening.
11. **Idempotency storage:** Proposed not using `messaging.processed_messages` for the worker; confirm no operational requirement to retain processed-message rows for this consumer.
12. **Exactly-once:** Cannot guarantee exactly one SMS in the crash-after-provider-success-before-DB-commit window without provider idempotency support; stub has none. Plan accepts at-least-once and records the trade-off.
13. **No real SMS provider/contact lookup:** The existing stub takes `recipientId` and optional `phoneNumber`; there is no customer phone lookup in notifications today. Issue #72 reuses the stub; real provider/contact integration is out of scope.

### 18.2 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Duplicate SMS on crash after provider success before DB update | Document at-least-once; pass stable idempotency metadata; terminal checks prevent post-commit duplicates; do not claim exactly-once. |
| Stale retry overwrites `DELIVERED`/`UNDELIVERED` | Row lock + terminal guard in repository; tests for stale retry after sent. |
| Retry message lost between DB commit and wait-queue publish/ACK | Publish with confirms before ACK; do not ACK on publish failure; redelivery reconciliation uses persisted attempt count; tests for publish-failure crash path. |
| Hidden retry loop or infinite requeue | DB attempt cap 4; wait queue only on retryable failure before cap; invalid/unrecoverable messages to DLQ; transport retry separate and bounded. |
| Generic transport retry miscounts SMS retries | Use separate header and DB `attempts`; worker ignores `x-retry-count` for provider attempts; tests assert no extra wait queue after attempt 4. |
| Two consumers after extraction | Remove `PaymentNotificationConsumer` from API `NotificationsModule`/composition; assert API logs/no subscription; worker is the only consumer on `notification.payment`. |
| Worker reconnect leaves subscription dead | Add resubscribe on consumer channel close or supervisor retry; test broker restart/reconnect; worker health reflects readiness. |
| Package extraction breaks Drizzle migration discovery | Keep schema path/re-export verified; run `drizzle-kit generate` and confirm no table drops; run architecture boundary tests. |
| Test duration with real TTL wait queues | Use test-specific short delays via env; poll with deadlines (no fixed sleeps); keep Docker testcontainers. |
| Compose startup race | Compose depends_on health/completion + worker internal reconnect/subscription retry + worker healthcheck; verify logs in operational test. |
| Sensitive data leakage in logs | Structured log allowlist; safe error codes/messages; no phone numbers, raw provider payloads, credentials, or full SMS bodies. |
| Existing tests fail due changed retry count/imports | Update intentionally changed tests and imports; move notification consumer tests to worker; keep regression suite passing. |

### 18.3 Blockers before implementation

- User approval of this plan, especially: exact delay values, retryable field/classification defaults, new packages/extraction boundary, and any schema decision.
- Confirmation that existing `apps/api` behavior change from 3 total attempts to 4 total attempts is intended (Issue #72 wording supports it).

---

## 19. Implementation order (TDD sequence)

1. **Inspect and baseline** [already done in this plan]: notification module, outbox, RabbitMQ consumer/topology, SMS stub/ports, Docker Compose/Dockerfile, tests/CI/ADRs.
2. **Confirm decisions:** approve 1 initial + 3 retries = 4 total attempts, retry delay values, error classification contract/stub mode, package extraction boundary, schema ownership, queue binding, and push behavior.
3. **Choose smallest worker extraction boundary:** create `@repo/notifications` (and shared messaging/database packages as approved), move framework-free/application code and schemas with compatibility re-exports; keep API tests/architecture checks green.
4. **Add failing tests for retry counting and state transitions:** unit tests for initial + 3 retries, exhaustion at 4, status transitions, attempt number/header contract, retry delay/stage selection; update existing `NOTIFICATION_MAX_ATTEMPTS` test to fail (expect 4).
5. **Add failing tests for permanent vs retryable errors:** classification contract, permanent bypass of wait queue, safe error persistence, unknown handling; update stub tests.
6. **Add failing tests for payment-state isolation:** repository/worker unit tests plus the real API+worker test asserting `COMPLETED` and wallet/ledger unchanged after exhaustion.
7. **Add RabbitMQ integration tests for wait-queue routing and retry exhaustion:** real broker TTL/DLX round trips, headers, no fifth retry, DLQ for invalid, duplicate delivery; do not mock wait queues.
8. **Add PostgreSQL integration tests for notification status/attempt persistence:** terminal guards, four attempts, unique constraints, concurrent duplicates.
9. **Add worker startup/consumer/config/health/shutdown/reconnect tests** (unit/standalone).
10. **Add Dockerfile and Compose service:** build worker image and add service/healthcheck/depends_on/env; validate with `docker compose config` and prepare operational verification.
11. **Confirm new tests fail for the expected missing behavior** (retries, classification, worker extraction) before implementing.
12. **Implement extraction and retry flow using existing abstractions:** `@repo/notifications` extraction, worker app, `NotificationDeliveryConsumer`, `NotificationRetryPublisher`/wait queues, repository guards, classification contract, stub modes, API removal of notification consumer, config/env.
13. **Run focused tests:** worker unit tests, delivery service tests, repository/Postgres integration, RabbitMQ retry integration; fix failures.
14. **Run payment/outbox regression tests:** outbox e2e, idempotent consumer, message consumer unit tests, payment happy-path/timeout/refusal e2e; ensure payment state untouched.
15. **Run the full applicable test suite:** `pnpm --filter api test`, worker tests, package tests, lint, typecheck, build, OpenAPI check.
16. **Verify Compose builds and starts API, PostgreSQL, RabbitMQ, migrate, and worker** using section 14 operational procedure (including retry exhaustion and payment isolation).
17. **Update docs:** ADR, `docs/design` diagrams, README, `.env.example`, CI workflow; no weakening of tests. Then request review.

---

## 20. Acceptance checklist mapped to Issue #72

- [ ] Dedicated `apps/notifications-worker` application exists with its own entry point, Nest module, config validation, and Dockerfile.
- [ ] API no longer consumes `notification.payment`; exactly one consumer (worker) is registered on the main queue.
- [ ] Payment reaches `COMPLETED` through the normal API flow; outbox publishes `payment.completed`; worker consumes it without a second notification pipeline.
- [ ] Worker renders existing SMS template and invokes existing SMS channel port/stub adapter.
- [ ] Retry convention is initial attempt (attempt 1) + retry 1 (attempt 2) + retry 2 (attempt 3) + retry 3 (attempt 4); no fifth attempt.
- [ ] `notifications.attempts` and `notification_attempts` accurately record 1–4 for repeated retryable failures; success records `sent` and `sent_at`/provider reference.
- [ ] Retryable failures route through actual RabbitMQ wait queues (`notification.payment.wait.<stage>.<delayMs>`) with TTL/DLX back to `notification.payment`; no mocked wait-queue calls in main integration tests.
- [ ] Permanent failures bypass wait queues and transition directly to `undelivered` with safe persisted error code/message.
- [ ] After retry 3 fails, notification row is `undelivered` (attempts 4), final message is ACKed, and no wait-queue message is published.
- [ ] Duplicate delivery, broker redelivery, stale retry, and concurrent duplicates do not create duplicate notification rows, duplicate attempts, or overwrite `sent`/`undelivered`.
- [ ] Worker persists status/attempts/error safely; no sensitive data in logs.
- [ ] Payment remains `COMPLETED`; payment history/version, wallet balances, holds, ledger transactions, audit rows, outbox rows, and biller request count are unchanged after notification exhaustion; no refund/release created.
- [ ] Worker handles DB/RabbitMQ unavailable, invalid payload, retry publish failure, and graceful shutdown; reconnect/resubscribe behavior is tested or verified as supported.
- [ ] Worker runs as a separate Compose service using `db` and `rabbitmq` service hostnames, healthchecked readiness, and does not rely only on `depends_on`.
- [ ] Operational verification procedure proves separate API/worker processes, RabbitMQ connection, SMS invocation, wait-queue retries, `undelivered`, and `COMPLETED` payment.
- [ ] Unit, real PostgreSQL, real RabbitMQ, worker, and payment/outbox regression tests pass; lint/typecheck/build/OpenAPI checks pass.
- [ ] ADR, diagrams, README, `.env.example`, and prompt log are updated during implementation (planning-only leaves them untouched now).

---

## 21. Architecture diagrams

### 21.1 Payment completion → outbox → RabbitMQ → notifications-worker → SMS provider

```mermaid
sequenceDiagram
    autonumber
    participant Client
    participant API as API Payment Flow
    participant DB as PostgreSQL
    participant Relay as OutboxRelay (API process)
    participant MQ as RabbitMQ
    participant Worker as notifications-worker
    participant SMS as SMS channel stub

    Client->>API: Payment request (normal flow)
    API->>DB: Payment outcome transaction: payment COMPLETED + settlement + audit + outbox payment.completed
    DB-->>API: COMMIT (outbox row durable)
    API-->>Client: COMPLETED response

    loop Outbox polling (FOR UPDATE SKIP LOCKED)
        Relay->>DB: claim pending outbox row
        Relay->>MQ: publish envelope to paylink.events (routing key payment.completed, confirm)
        MQ->>DB: delivery persisted in durable queue
        Relay->>DB: mark outbox published
    end

    MQ-->>Worker: deliver message from notification.payment
    Worker->>Worker: validate envelope + payload schema
    Worker->>DB: create/load notification row(s) per messageId+channel (pending)
    Worker->>SMS: send SMS (SmsNotificationChannel)
    SMS-->>Worker: sent providerMessageId or failed(retryable/errorCode)
    Worker->>DB: record attempt + status (transaction, row lock)
    Worker->>MQ: ACK original message (after commit / retry publish confirm)
```

### 21.2 Initial attempt → wait queues → retry attempts → UNDELIVERED

```mermaid
flowchart TD
    A["Message consumed from notification.payment<br/>header x-notification-retry-count absent/0"] --> B["Validate envelope and payload"]
    B -->|invalid| DLQ["nack(requeue=false) -> notification.payment.dlq"]
    B --> C["Create or load notification row<br/>attempts = 0, status = pending"]
    C --> D["Lock row FOR UPDATE<br/>attempt number = attempts + 1"]
    D --> E["Initial SMS attempt (attempt 1)"]
    E -->|success| SENT["status = sent, sent_at set<br/>ACK message"]
    E -->|permanent failure| UND["status = undelivered<br/>record failed attempt<br/>no wait queue, ACK message"]
    E -->|retryable failure| F1["record failed attempt<br/>attempts = 1, status = failed<br/>publish stage 1 wait queue (confirm)"]
    F1 --> W1["notification.payment.wait.1.delay1<br/>TTL expires -> DLX to notification.payment"]
    W1 --> R1["Retry 1 message consumed<br/>header = 1; attempt 2"]
    R1 --> E1["SMS attempt 2"]
    E1 -->|success| SENT
    E1 -->|permanent failure| UND
    E1 -->|retryable failure| F2["record failed attempt<br/>attempts = 2, status = failed<br/>publish stage 2 wait queue (confirm)"]
    F2 --> W2["notification.payment.wait.2.delay2<br/>TTL expires -> notification.payment"]
    W2 --> R2["Retry 2 message consumed<br/>header = 2; attempt 3"]
    R2 --> E2["SMS attempt 3"]
    E2 -->|success| SENT
    E2 -->|permanent failure| UND
    E2 -->|retryable failure| F3["record failed attempt<br/>attempts = 3, status = failed<br/>publish stage 3 wait queue (confirm)"]
    F3 --> W3["notification.payment.wait.3.delay3<br/>TTL expires -> notification.payment"]
    W3 --> R3["Retry 3 message consumed<br/>header = 3; attempt 4"]
    R3 --> E3["SMS attempt 4"]
    E3 -->|success| SENT
    E3 -->|permanent failure| UND
    E3 -->|retryable failure| EX["attempts = 4, status = undelivered<br/>retry exhausted; no wait queue<br/>ACK message"]
    UND --> ACK["ACK message after DB commit"]
    SENT --> ACK
    EX --> ACK
```

### 21.3 Docker Compose services and dependencies

```mermaid
flowchart LR
    subgraph Compose["docker-compose.yaml (default network)"]
        migrate["migrate<br/>apps/api/Dockerfile<br/>pnpm db:migrate"]
        api["api<br/>apps/api/Dockerfile<br/>port 3000<br/>HTTP + payment/orchestration + outbox relay"]
        worker["notifications-worker<br/>apps/notifications-worker/Dockerfile<br/>port 3001 internal health<br/>notification consumer + retry publisher"]
        db[("db: postgres:18-alpine<br/>volume db-data<br/>healthcheck pg_isready")]
        rabbit[("rabbitmq: rabbitmq:4-management-alpine<br/>5672 / 15672<br/>volume rabbitmq-data<br/>healthcheck diagnostics ping")]
        mock["mock-billers<br/>apps/mock-billers/Dockerfile<br/>4000-4004"]
        web["web<br/>apps/web/Dockerfile<br/>port 8080"]
    end

    migrate -->|depends_on healthy| db
    migrate -->|depends_on healthy| rabbit
    api -->|depends_on healthy| db
    api -->|depends_on healthy| rabbit
    api -->|depends_on completed| migrate
    api -->|depends_on healthy| mock
    worker -->|depends_on healthy| db
    worker -->|depends_on healthy| rabbit
    worker -->|depends_on completed| migrate
    web -->|depends_on| api
    api -->|publishes events / consumes health| rabbit
    api -->|SQL| db
    worker -->|consumes notification.payment / wait queues| rabbit
    worker -->|notifications schema SQL| db
    api -->|HTTP biller calls| mock
```
