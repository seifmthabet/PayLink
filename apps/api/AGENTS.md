# PayLink API agent guide

This file is the contract for work in `apps/api`. Read the root `AGENT.md` first.

## Module layout

Every feature module lives in `src/modules/<feature>` and has this shape:

```text
src/modules/<feature>/
  <feature>.module.ts     # Nest wiring only
  index.ts                # the public surface for other modules
  api/                    # controllers, request schemas, response mapping
  application/            # use cases and outbound ports
  domain/                 # entities, value objects, rules
  infrastructure/         # Drizzle schemas and adapters
```

- `src/common`, `src/config`, `src/database` and `src/messaging` are shared
  infrastructure, not feature modules.
- Cross-module imports must target `<module>/index.js`. Never import another
  module's `api/`, `application/`, `domain/`, `infrastructure/` or Drizzle
  schema directly.
- A module exposes only the ports and read models other modules may use from
  its `index.ts`.
- Every feature module also exports its Nest module class from `index.ts`.
- The composition root (`src/app.module.ts`) imports every feature module
  through `<module>/index.js`.

### Shared database infrastructure

`src/database` is shared infrastructure and exposes `src/database/index.ts`:

- Import `DATABASE_CONNECTION`, `DATABASE_POOL`, `DATABASE_HEALTH` and their
  types only from `database/index.js`.
- Health checks use `DATABASE_HEALTH`; controllers must not inject the raw
  `pg.Pool`.
- Feature modules own their Drizzle schemas; the database module owns the
  connection, its lifecycle and its health probe.

### Shared messaging infrastructure

`src/messaging` stays outside `src/modules` but follows the same dependency
rules:

- Consumers import only `src/messaging/index.js`. Concrete adapters such as
  `RabbitMqClient`, `RabbitMqEventPublisher`, `RabbitMqJobScheduler` and
  `RabbitMqMessageConsumer` stay private to the module.
- Use the `EVENT_PUBLISHER`, `JOB_SCHEDULER`, `MESSAGE_CONSUMER` and
  `MESSAGING_HEALTH` tokens. Controllers must inject `MESSAGING_HEALTH`, never a
  concrete RabbitMQ class.
- Transport failures are mapped to the framework-free errors in
  `src/common/errors/domain.error.ts`.
- `MessagingModule` exports only ports, not adapters, so callers cannot
  accidentally bypass the abstraction.
- RabbitMQ consumers use dedicated consumer channels separate from the
  publisher confirm channel, configure `prefetch`, validate incoming `Envelope`
  payloads, acknowledge manually (`noAck: false`) only after DB commit, use
  bounded delayed retries (`<queue>.retry.delay.<ms>`), and reject malformed or
  exhausted messages with `requeue = false` (`nack(..., false, false)`) to DLQ.

## Dependency direction

```text
api -> application -> domain
infrastructure -> application ports + domain
module wires ports to adapters
```

- `domain/` imports no NestJS, Drizzle, `pg`, HTTP or database modules. Use plain
  TypeScript and `@repo/shared-kernel` primitives such as `Money`.
- `application/` imports no `@nestjs/*`, `drizzle-orm`, `pg`, or
  `infrastructure/`. Use-case services are plain classes wired by the module.
- `infrastructure/` may use NestJS DI, but it maps database and transport errors
  to the framework-free errors in `src/common/errors/domain.error.ts`. It must
  not throw `HttpException` subclasses.
- `api/` owns HTTP concerns: Zod request schemas, status codes and response
  mapping. Do not return ORM rows directly, import `infrastructure/`, or import
  `src/database`; only `infrastructure/` touches the database.
- `application/` and `infrastructure/` never import `api/`. The layer direction
  is enforced by `test/architecture-boundaries.spec.ts`.

## Errors

Throw `EntityNotFoundError`, `ConflictDomainError`, `DomainValidationError` and
the other `src/common/errors/domain.error.ts` classes. The global exception
filter maps them to 404/409/422. Zod handles malformed request bodies (400);
domain errors handle invariant violations (422).

## Authentication

- Admin routes use `@Roles(Role.Admin)` and `@CurrentUser()`.
- Customer/agent routes use `@Roles(...)` explicitly. Do not leave a route
  without `@Public()`, `@Roles()`, `@Can()` or `@Can.Anyone()`.
- Never hardcode an actor id. Audit events use the authenticated user id.

## Database and migrations

- One PostgreSQL schema per module, declared in
  `src/modules/<feature>/infrastructure/*.schema.ts`.
- `drizzle.config.ts` discovers `./src/modules/*/infrastructure/**/*.schema.ts`.
  New schema files must keep that path; the architecture test fails a schema
  file outside it.
- The `drizzle/` folder has exactly one base snapshot. Add migrations with
  `pnpm --filter api db:generate`; never edit an applied migration.
- Before `db:generate`, confirm the module lives under `src/modules` and its
  schema is matched by the glob, or Drizzle can generate table drops.

## Transactions and audit

- Use `AUDIT_TRANSACTION_FACTORY.forTransaction(tx)` from `modules/audit/index.js`
  inside the module's transaction for any use case that mutates database state.
  The audit row in `audit.audit_log` must commit or roll back with the change.
- Do not create module-local audit tables or adapters; all feature modules
  (accounts, wallets, payments, biller-catalog) share `audit.audit_log` through
  `AuditPort`.
- Failed security events that do not belong to a successful DB transaction
  (e.g. failed login attempts) use `AUDIT_PORT` directly on the pooled
  connection so they persist independently rather than rolling back.

## Transactional outbox

- `src/modules/outbox` owns the `messaging` PostgreSQL schema:
  `messaging.outbox_messages` (with the `OutboxRelay` background worker) and
  `messaging.processed_messages` (consumer deduplication).
- Producers inject `OUTBOX_WRITER` from `modules/outbox/index.js` and call
  `enqueue(envelope, tx)` inside their active database transaction; `tx` is
  typed as opaque `OutboxTransaction` so `application/` ports remain decoupled
  from Drizzle.
- Consumers inject `PROCESSED_MESSAGE_STORE` from `modules/outbox/index.js`
  and pass it to `MESSAGE_CONSUMER.consume(...)` so `(consumer_name, message_id)`
  is claimed atomically in the same PostgreSQL transaction as business writes.
- `OutboxRelay` claims batches with `FOR UPDATE SKIP LOCKED`, publishes through
  `EVENT_PUBLISHER`, and retries failures with exponential backoff. It skips
  polling when `MESSAGING_HEALTH.isEnabled()` is false (in-memory mode).
- Consumers must deduplicate on `(consumer_name, Envelope.messageId)` for
  at-least-once delivery.

## Wallet ledger

- `wallet-ledger/domain/` owns amount, entry, transaction and wallet-owner
  invariants: valid decimal amounts, exactly two decimal places,
  `NUMERIC(19,2)` range, non-zero entries, required reference, and a zero-sum
  transaction.
- `wallet-ledger/application/wallet-ledger.service.ts` only validates the
  owner/wallet id and hands normalized input to the port; keep money and
  balance rules out of it.
- The deferred `wallet.ledger_transactions_zero_sum_ck` trigger repeats the
  zero-sum check as defence in depth, so repository calls bypassing the domain
  still fail.
- Ledger balances are derived from immutable entries: `AVAILABLE` entries are
  spendable and `HELD` entries are reserved. `getWalletBalance` remains the
  available balance; use `WalletHoldService.getWalletBalances` for available,
  held and total.
- Any wallet write that reads or changes a balance locks wallet rows with
  `SELECT … FOR UPDATE` first. Multi-wallet writes lock distinct ids in
  ascending order. Keep new debit, hold, capture and release paths on this
  protocol so they serialize with existing ledger writes.
- A hold writes its hold row, its balanced `AVAILABLE`/`HELD` ledger entries,
  and its audit event in one transaction. `payment_id` is the idempotency key;
  same-payment/same-amount retries return the original hold without new ledger
  or audit rows.
- Capture and release lock wallet rows before locking the hold row. They move
  balances only through immutable, zero-sum ledger entries, update the hold
  state and write the audit event in the same transaction. Final-state retries
  are idempotent; capture and release cannot reverse one another.
- Capture creates `biller:<billerId>` and `platform:fee` wallets on demand.
  Positive commission must target an existing `AGENT` wallet; never create an
  agent wallet as part of capture.

## Testing

- Unit tests sit beside source as `*.spec.ts`.
- End-to-end tests live in `test/*.e2e-spec.ts` and run against a real
  PostgreSQL container with the real migrations.
- `test/architecture-boundaries.spec.ts` enforces module location, layer
  purity, cross-module imports and domain-only rules. Extend it when adding a
  new architectural rule.

## Provider protocols and biller integration

- All provider-specific code (outbound adapters, inbound callback controllers/wire
  schemas/HMAC checks, settlement CSV sources, and provider URLs/timeouts/secrets)
  belongs exclusively in `src/modules/biller-integration/infrastructure/<biller>/`
  and `src/modules/biller-integration/api/` (see ADR 0017).
- Never reference concrete provider tokens (`TOPUPNET`, `ELECTROCO`, `AQUACO`,
  `NETCO`) in `payments`, `reconciliation`, or any other feature module outside
  `biller-integration`. `test/architecture-boundaries.spec.ts` fails on violations.
- Inbound callbacks follow `BillerCallbackProtocol` (in `biller-integration`,
  verifying raw-body signatures, replay window, and wire schema) → canonical
  `BillerCallbackEvent` → `ApplyBillerCallbackService` (in `payments`) →
  `BillerOutcomeHandler.applyBillerCallback`. Controllers map outcome
  dispositions (`APPLIED`/`IGNORED` → 200, `SETTLEMENT_CONFLICT`/`VERSION_CONFLICT`
  → 409, `ILLEGAL_TRANSITION` → 422, `NOT_FOUND` → 404).
- Settlement ingestion in `reconciliation` consumes normalized rows through
  `SETTLEMENT_SOURCE_REGISTRY` exported by `biller-integration/index.js`.
- Run focused checks from the repository root:

```sh
pnpm --filter api test
pnpm --filter api lint
pnpm --filter api build
pnpm exec vitest run --config ./vitest.config.e2e.ts test/<name>.e2e-spec.ts
```

Run e2e tests from `apps/api` so the workspace resolves Vitest.
