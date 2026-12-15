# PayLink API — module responsibilities and boundary review

Scope: `apps/api` baseline review originally conducted at commit `cc9461d` (2026-12-13) and updated after refactoring workstreams W0–W6 (`refactor-plan.md`, ADR 0017).

> **Post-refactor status (W0–W6 complete, 2026-12-15):** The TopUpNet callback
> route/protocol/secret (W1) and per-biller settlement CSV sources/URLs (W2) have
> been moved into `biller-integration`; OpenAPI is now generated from Nest
> metadata into [docs/openapi.json](./openapi.json) with planned routes separated
> into [docs/roadmap/openapi.planned.yaml](./roadmap/openapi.planned.yaml) (W3);
> callback status dispositions and replay-window checks are enforced (W4);
> `architecture-boundaries.spec.ts` bans provider tokens outside
> `biller-integration`, and inbound callback + OpenAPI drift contract tests are
> active (W5); and [ADR 0017](./adr/0017-biller-integration-owns-provider-protocols.md)
> records the boundary rules (W6). Sections below retain the original audit
> context with updated module ownership links.

---

## 1. Executive summary

- The API is a **hexagonal NestJS application**: 12 feature modules under
  `src/modules/*`, each split into `api/`, `application/`, `domain/` and
  `infrastructure/`, with a Nest module that only wires ports to adapters. A
  test (`test/architecture-boundaries.spec.ts`) enforces most of the layer and
  cross-module import rules.
- **`payments` is not the whole payment flow yet.** It currently owns the
  payment aggregate, persisted lifecycle, outcome convergence, payment lookup
  and idempotency primitives. There is **no create-payment endpoint** and **no
  code that calls `BillerAdapter.pay()`**. `BillerAdapterFactory` is exported
  but consumed by nobody.
- **The TopUpNet callback is genuinely misplaced.** Three payments files
  (`api/topupnet-callback.controller.ts`, `api/topupnet-callback.schemas.ts`,
  `application/topupnet-callback.service.ts`), their specs, the controller
  wiring in `payments.module.ts` and the `TOPUPNET_CALLBACK_SECRET` read all
  encode TopUpNet's wire protocol inside payments. Payments knows a specific
  biller code, HTTP header name, HMAC format, event name and failure codes.
- **The deeper problem is not imports.** Payments never imports
  `biller-integration`, so the architecture test cannot catch this. It is a
  *logical* ownership violation of requirement **N-05** ("adding a biller
  changes 0 files outside Biller Integration and configuration"). The same
  violation exists a second time in `reconciliation`, which owns per-biller
  settlement CSV adapters and biller base URLs.
- **What is generic must stay in payments**: resolving the payment, validating
  biller/amount, claiming callback identity, applying the lifecycle transition
  and settling the wallet. Only the protocol layer (route, signature, payload
  schema, mapping to canonical outcome) should move.

---

## 2. How the API is structured

| Layer / area | Rule |
| --- | --- |
| `src/modules/<feature>` | One feature module per bounded concern |
| `<module>/<feature>.module.ts` | Nest wiring only (providers, ports → adapters) |
| `<module>/index.ts` | The only public surface; exports the Nest module + ports/read models |
| `api/` | Controllers, Zod schemas, status codes, response mapping |
| `application/` | Use cases and outbound ports; framework-free |
| `domain/` | Entities, value objects, rules; no Nest/Drizzle/HTTP |
| `infrastructure/` | Drizzle schemas, repositories and transport adapters |
| Cross-module import | Must target `<module>/index.js` only |
| Database | One PostgreSQL schema per module (`accounts`, `wallet`, `payments`, `catalog`, `audit`, `messaging`, `fees`, `fraud`, `notifications`, `reconciliation`, `biller_integration`) |
| Shared infra | `src/common`, `src/config`, `src/database`, `src/messaging` (not feature modules) |

The composition root is `src/app.module.ts`. Dependencies between feature
modules currently look like this:

```mermaid
graph TD
  Accounts --> Audit
  Accounts --> Settings
  Accounts --> Wallets
  BillerCatalog --> Audit
  Bills["biller-integration"] --> BillerCatalog
  Bills --> Payments
  Fees --> Audit
  Fees --> BillerCatalog
  Fraud --> Audit
  Fraud --> Accounts
  Fraud --> Settings
  Fraud --> Payments
  Payments --> Audit
  Payments --> Outbox
  Payments --> Wallets
  Payments --> BillerCatalog
  Reconciliation --> Audit
  Outbox --> Messaging
  Wallets --> Audit
```

Two edges matter for this review:

- `biller-integration → payments` already exists (the NetCo batch worker calls
  `BillerOutcomeHandler`). Moving the callback there does **not** introduce a
  new direction or a cycle.
- Nothing in `payments` imports `biller-integration`. That is why the TopUpNet
  callback can hide there without failing `architecture-boundaries.spec.ts`.

---

## 3. Module inventory

Non-test source size is approximate and included to show relative weight.

| Module | Responsibility | Owns (PostgreSQL) | HTTP surface | Depends on | Notes |
| --- | --- | --- | --- | --- | --- |
| **accounts** (~1.2k LOC) | Registration, login, current account, admin verification; provisioning a wallet on registration | `accounts.account` | `POST /v1/auth/register`, `POST /v1/auth/login`, `GET /v1/auth/me`, `POST /v1/admin/users/:id/verification` | audit, settings, wallets | scrypt hash, JWT issuer, security audit |
| **wallets** / wallet-ledger (~2.2k LOC) | Immutable ledger, available/held balances, holds, capture/release, system wallets, agent cash top-up | `wallet.wallets`, `ledger_transactions`, `ledger_entries`, `wallet_holds` | `GET /v1/wallet`, `GET /v1/wallet/transactions`, `POST /v1/wallet/top-ups` | audit | zero-sum ledger trigger; `payment_id` is hold idempotency key |
| **biller-catalog** (~2.0k LOC) | Billers, services, required input fields, amount ranges, input validation; customer read + admin manage | `catalog.billers`, `biller_services`, `input_fields` | `GET /v1/billers`, `GET /v1/billers/:code`, `POST/PATCH /v1/admin/billers*`, `POST/PATCH /v1/admin/services*`, `POST/PATCH /v1/admin/input-fields*` | audit | source of truth for biller codes used by integration |
| **biller-integration** (~3.4k LOC) | One adapter per biller; protocol translation to canonical results; inbound callback protocol; settlement CSV sources; NetCo batch store/worker | `biller_integration.netco_batches`, `netco_batch_items` | `POST /v1/callbacks/topupnet` | database, biller-catalog, payments | exports `BILLER_ADAPTER_FACTORY`, `SETTLEMENT_SOURCE_REGISTRY` + canonical types (see [biller-integration README](../apps/api/src/modules/biller-integration/README.md)) |
| **payments** (~2.9k LOC) | Payment aggregate + lifecycle, versioned persistence, outcome convergence, payment lookup, idempotency primitives, generic callback intake (`ApplyBillerCallbackService`) | `payments.payment`, `payment_history`, `biller_callback_events`; `idempotency_keys` (`public` table, ADR 0003) | `GET /v1/payments/:reference`, `GET /v1/support/payments/:reference` | audit, outbox, wallets, biller-catalog | **no create-payment endpoint yet**; biller-agnostic |
| **fees** (~1.0k LOC) | Fee policies (fixed/percentage/tiered), promotions, quote calculation | `fees.fee_policies`, `fee_promotions` | `GET /v1/admin/fee-rules`, `PUT /v1/admin/fee-rules/:id`, `POST /v1/admin/promotions` | audit, biller-catalog | |
| **fraud** (~1.4k LOC) | Velocity detection, account blocks, account limit reservation/finalization | `fraud.payment_velocity_accounts`, `payment_attempts`, `account_payment_blocks`, `account_limit_accounts`, `account_limit_reservations` | none | audit, accounts, settings, payments | reads payment usage through `PAYMENT_LIMIT_USAGE_PORT` |
| **notifications** (~1.0k LOC) | Templates/rendering, channel ports (SMS/email/push) and persistence; channels are stubs | `notifications.notifications`, `notification_attempts` | none | none yet | **no consumer wired**; templates exist but nothing turns outbox events into notifications |
| **outbox** (~0.7k LOC) | Transactional outbox + relay worker; consumer dedup store | `messaging.outbox_messages`, `processed_messages` | none | messaging | publishes via `EVENT_PUBLISHER`; no consumers yet |
| **audit** (~0.5k LOC) | Shared append-only audit log for every module, in-transaction and pooled modes | `audit.audit_log` | none | database | |
| **reconciliation** (~0.9k LOC) | Scheduled settlement ingestion via `SETTLEMENT_SOURCE_REGISTRY`, SHA-256 file idempotency, stores normalized files/items | `reconciliation.settlement_files`, `reconciliation_items` | none | database, audit, biller-integration | biller-agnostic (see [reconciliation README](../apps/api/src/modules/reconciliation/README.md)) |
| **settings** (small) | Temporary config-driven limits provider | none | none | none | |
| **common** | Health, auth guard/policy, exception filter, validation pipe, Swagger | — | `GET /health` | — | |
| **database** | Connection, pool, health, migrations | — | — | — | |
| **messaging** | RabbitMQ / in-memory publisher, scheduler, consumer | — | — | — | |

### Database ownership map

| Schema | Tables | Owner |
| --- | --- | --- |
| `accounts` | `account` | accounts |
| `wallet` | `wallets`, `ledger_transactions`, `ledger_entries`, `wallet_holds` | wallets |
| `catalog` | `billers`, `biller_services`, `input_fields` | biller-catalog |
| `payments` | `payment`, `payment_history`, `biller_callback_events` | payments |
| `public` | `idempotency_keys` | payments |
| `biller_integration` | `netco_batches`, `netco_batch_items` | biller-integration |
| `fees` | `fee_policies`, `fee_promotions` | fees |
| `fraud` | `payment_velocity_accounts`, `payment_attempts`, `account_payment_blocks`, `account_limit_accounts`, `account_limit_reservations` | fraud |
| `notifications` | `notifications`, `notification_attempts` | notifications |
| `messaging` | `outbox_messages`, `processed_messages` | outbox |
| `reconciliation` | `settlement_files`, `reconciliation_items` | reconciliation |
| `audit` | `audit_log` | audit |

---

## 4. Payments module deep dive

### 4.1 Domain (`domain/`)

- `Payment` is the aggregate. Status is private and only changes through
  `Payment.apply(trigger, options)`, which consults
  `PAYMENT_TRANSITIONS`; refused transitions leave state, version and history
  untouched.
- Statuses: `INITIATED → FUNDS_HELD → SENT_TO_BILLER → COMPLETED`, plus
  `REJECTED`, `FAILED`, `UNKNOWN`, `REFUNDED`. `COMPLETED`/`REJECTED`/
  `REFUNDED` are final.
- Every applied transition increments `version` and appends an immutable
  `PaymentHistoryEntry` (trigger, note, actor, allowlisted metadata).
- Persistence invariants also live in the schema: `total = amount + fee`,
  `0 <= commission <= fee`, positive amounts, status check, non-negative
  version.

### 4.2 Application (`application/`)

| File | Responsibility |
| --- | --- |
| `biller-outcome.handler.ts` | **The single convergence path** for sync response, callback, re-query and reconciliation. Locks the payment row, guards final/illegal states, applies transitions, saves with version+status guard, then captures/releases the hold, writes audit and enqueues the outbox event in one transaction. |
| `biller-outcome.port.ts` | Transaction context and ports (`PaymentOutcomeTransactionPort`, `BillerOutcomeSettlement`, callback identity, logger). |
| `get-payment-by-reference.service.ts` | Reads a payment + history and composes ledger, outbox and biller label from other modules. Ownership is a SQL predicate, not a post-fetch check. |
| `payment-query.port.ts` | `PaymentAccessScope` (`customer`/`agent`/`support`) + read models. |
| `idempotency.service.ts` | Claim/complete idempotency records, request hashing, in-progress wait. **Not consumed by any controller yet.** |
| `request-hash.ts` | Canonical request fingerprint. |
| `sleeper.port.ts` | Injectable delay for idempotency retry. |
| `payment-limit-usage.port.ts` | Read payment usage for fraud limits (consumed by fraud). |
| `topupnet-callback.service.ts` | **TopUpNet-specific** callback translation (see §5). |

### 4.3 Infrastructure (`infrastructure/`)

- `payment.schema.ts` — `payments.payment`, `payments.payment_history`,
  `payments.biller_callback_events` (unique on biller + external reference +
  status).
- `drizzle-payment.repository.ts` — aggregate load/save with optimistic guard.
- `drizzle-payment-outcome.transaction.ts` — one transaction exposing
  payments, callback identity, audit and outbox.
- `drizzle-payment-query.adapter.ts` — repeatable-read, read-only scoped lookup.
- `drizzle-idempotency.store.ts`, `idempotency-key.schema.ts`.
- `drizzle-payment-limit-usage.adapter.ts`.
- `nest-biller-outcome.logger.ts`.

### 4.4 API (`api/`)

- `PaymentQueryController` — `GET /v1/payments/:reference` for customer/agent,
  owner-scoped.
- `SupportPaymentQueryController` — `GET /v1/support/payments/:reference` for
  support, unscoped read.
- `TopUpNetCallbackController` — `POST /v1/callbacks/topupnet`, public,
  HMAC-verified.

### 4.5 What payments owns — and what it does not (yet)

**Owns now:** lifecycle model, persisted history, outcome convergence,
settlement orchestration (hold capture/release), lookup/visibility, callback
deduplication, idempotency primitives, limit-usage reads.

**Does not exist yet:**

- `POST /v1/payments` and the create-payment orchestrator (fraud check → fee →
  hold → send to biller → status).
- Any caller of `BILLER_ADAPTER_FACTORY` (so no code path invokes
  `TopUpNetAdapter.pay()` today).
- Any consumer of `IdempotencyService` (it is exported but unused).
- A consumer that turns `payment.completed` / `payment.failed` outbox events
  into notifications (`NotificationsModule` has no consumer).

This matters for the TopUpNet discussion: the callback is currently the *only*
inbound biller-outcome path that exists, and it is the only place in payments
that knows a concrete biller.

### 4.6 Outcome flow (correct and generic)

```text
sync response ─┐
callback ──────┤
re-query ──────┼─> BillerOutcomeHandler.applyBillerOutcome / applyBillerCallback
reconciliation ┘        │
                        ├─ lock payment row (FOR UPDATE)
                        ├─ final/illegal state guards
                        ├─ Payment.apply(...)
                        ├─ save with version + status guard
                        ├─ capture/release hold (same tx)
                        ├─ audit row (same tx)
                        └─ outbox event (same tx)
```

Everything in this diagram is payments' responsibility and should stay there,
including the `payments.biller_callback_events` claim that makes duplicate
callbacks idempotent in the same transaction as settlement.

---

## 5. The TopUpNet boundary violation

### 5.1 Exact inventory

| File | TopUpNet-specific content | Should live in |
| --- | --- | --- |
| `apps/api/src/modules/payments/api/topupnet-callback.controller.ts` | Route `v1/callbacks/topupnet`; `x-topupnet-signature` header; `sha256=<hex>` HMAC-SHA256 verification over raw body; reads `TOPUPNET_CALLBACK_SECRET` | biller-integration (TopUpNet adapter/anti-corruption layer) |
| `apps/api/src/modules/payments/api/topupnet-callback.schemas.ts` | Event name `topup.completed`; `topup_id`; `SUCCESS`/`FAILED`; `failure_code` | biller-integration |
| `apps/api/src/modules/payments/application/topupnet-callback.service.ts` | Hardcoded `biller.code !== 'TOPUPNET'`; maps `SUCCESS`/`FAILED` and `OPERATOR_REJECTED`; builds `PaymentOutcome` with `billerCode: 'TOPUPNET'`; actor `system:topupnet-callback` | split: canonical mapping in biller-integration; payment resolution/amount check/outcome apply in payments |
| `apps/api/src/modules/payments/payments.module.ts` | `TopUpNetCallbackController` + `TopUpNetCallbackService` providers | biller-integration module (or a generic callback module/controller) |
| `apps/api/src/config/env.validation.ts` | `TOPUPNET_CALLBACK_SECRET` validation/default | provider config (biller-integration TopUpNet config) |
| `apps/api/src/modules/biller-integration/infrastructure/topupnet/topupnet.config.ts` | Has `callbackUrl` but **not** the callback secret | should own the secret too |
| `apps/api/src/modules/biller-integration/README.md` | Documents the callback route as part of TopUpNet | accurate after the move |
| `payments/**/*.spec.ts` for the above | Controller + service tests | move with the code |

Note the split: the **outbound** half of TopUpNet (`topupnet.adapter.ts`,
`topupnet.config.ts`, contract tests) is already correctly in
`biller-integration`. Only the **inbound** half leaked into payments.

### 5.2 Why this is wrong

1. **It violates N-05 (modifiability).** Changing TopUpNet's callback format
   (header name, signature scheme, event field, failure codes) means editing
   `payments`, a core, money-moving module. Requirement N-05 says a biller
   change touches 0 files outside Biller Integration and configuration.
2. **Payments becomes biller-aware.** The service hardcodes `'TOPUPNET'`,
   `topup.completed` and `OPERATOR_REJECTED`. The next async biller (or a second
   callback for ElectroCo/AquaCo) invites a copy-paste branch in payments:
   `if (biller === 'X') ... else if (biller === 'Y') ...`.
3. **Ownership of the secret is split.** The callback URL is TopUpNet config in
   biller-integration, but the HMAC secret is validated in shared env config and
   consumed by the payments controller. One provider's credentials are spread
   across three modules.
4. **Tests and docs point at the wrong owner.** The biller-integration README
   documents a route implemented and tested in payments.
5. **The architecture test cannot see it.** There is no import from payments to
   biller-integration, so `architecture-boundaries.spec.ts` passes. The only
   thing preventing the violation is review discipline.

### 5.3 What is generic and what is provider-specific

| Generic (payments) | Provider-specific (biller-integration) |
| --- | --- |
| Resolve payment by reference (support scope) | HTTP path `/v1/callbacks/topupnet` |
| Reject unknown reference | Header `x-topupnet-signature` |
| Reject wrong biller or amount | HMAC-SHA256 over raw body, `sha256=<hex>` format |
| Claim `(biller, externalReference, status)` once | JSON schema: `event`, `topup_id`, `status`, `amount`, `failure_code` |
| Map canonical `COMPLETED`/`FAILED` to lifecycle | Map `SUCCESS`/`FAILED` and `OPERATOR_REJECTED` to canonical reasons |
| Settle hold, audit, outbox atomically | Callback secret and URL config |

### 5.4 Target design

The canonical pattern already used for outbound calls is: adapter translates
protocol ↔ canonical `BillerAdapter` results. Inbound callbacks should mirror
it:

```text
POST /v1/callbacks/topupnet (biller-integration)
  └─ TopUpNetCallbackAdapter
       ├─ verify HMAC with TopUpNet secret
       ├─ validate TopUpNet payload (Zod)
       └─ translate to canonical BillerCallbackEvent
              { billerCode, reference, outcome: COMPLETED|FAILED,
                externalReference, amount, failureReason?, source: CALLBACK }
                         │
                         ▼
            ApplyBillerCallbackService (payments)
              ├─ resolve payment by reference
              ├─ payment.biller.code === event.billerCode
              ├─ amount matches
              └─ BillerOutcomeHandler.applyBillerCallback(...)
```

Two placement options, both valid:

- **Option A (recommended): move the HTTP endpoint into `biller-integration`.**
  Each biller folder owns its inbound route, signature verification and
  payload schema. `BillerIntegrationModule` already imports `PaymentsModule`, so
  it can call a payments-owned, biller-agnostic `ApplyBillerCallbackService`.
- **Option B: keep one generic endpoint in payments** (`POST
  /v1/callbacks/:billerCode`) and inject a `BillerCallbackTranslator` port
  implemented by biller-integration. More indirection; only worth it if you
  want a single public webhook URL.

In both options, the **claim/dedup and settlement stay in payments**, because
callback identity must commit atomically with the money movement (ADR 0013).

### 5.5 Migration plan (Option A)

1. Add a canonical inbound type in
   `biller-integration/application/biller-callback.types.ts`:
   `{ billerCode, reference, externalReference, status: 'COMPLETED'|'FAILED',
   amount, failureReason?, failureCode? }`.
2. Add `callbackSecret` to `TopUpNetConfig`; validate it in
   `topupnet.config.ts` (and remove the `TOPUPNET_CALLBACK_SECRET` read from the
   payments controller).
3. Create
   `biller-integration/infrastructure/topupnet/topupnet-callback.ts` with HMAC
   verification + payload→canonical mapping, tested against the existing
   `test/contracts/topupnet-stub-server.ts`.
4. Move the controller to
   `biller-integration/api/topupnet-callback.controller.ts`; it only verifies,
   parses and delegates. Keep `rawBody: true` (already enabled in `main.ts`).
5. In payments, add `ApplyBillerCallbackService` that is biller-agnostic:
   resolve by reference, compare `payment.billerId`'s code with the event's
   `billerCode`, compare amount, call `BillerOutcomeHandler`. Remove
   `TopUpNetCallbackService` and its hardcoded `'TOPUPNET'` and failure mapping.
6. Update `PaymentsModule` / `BillerIntegrationModule` providers; move/replace
   the two specs; delete `api/topupnet-callback.*` from payments.
7. Update `biller-integration/README.md` and the generated `docs/openapi.json`
   if the route is documented there; keep `payments.biller_callback_events`
   unchanged. *(Completed in W1/W3/W6; see [ADR 0017](./adr/0017-biller-integration-owns-provider-protocols.md).)*

Estimated touch: ~3 files moved, 1 new translator, 1 new generic service,
~2 module files, ~4 specs. No database migration.

### 5.6 What must **not** move

- `BillerOutcomeHandler` and its transition/version guards.
- The `payments.biller_callback_events` claim and its unique index.
- Hold capture/release, audit and outbox writes.
- The payment lookup and amount validation semantics.

Moving these would break the single convergence path and the atomic
"callback identity + settlement" guarantee.

---

## 6. Other boundary findings

### 6.1 Reconciliation also owns per-biller protocol knowledge

`apps/api/src/modules/reconciliation/infrastructure/settlement-adapters.ts`
contains `ElectroCoSettlementAdapter`, `AquaCoSettlementAdapter`,
`TopUpNetSettlementAdapter` and `NetCoSettlementAdapter`; the module also owns
each biller's base URL (`settlement-ingestion.config.ts`). This is the same N-05
problem as §5: adding a biller requires touching reconciliation. The settlement
file format is part of the biller integration (it is another biller protocol:
CSV, amount units, headers, status vocabulary), not of the reconciliation
aggregation concern. Recommended target:

- Each biller adapter declares a `settlementSource` capability (fetch + parse +
  normalize to canonical rows), or biller-integration exposes a
  `SETTLEMENT_SOURCE_REGISTRY`.
- Reconciliation keeps the durable file store, idempotency, scheduling, audit
  and the reconciliation-item tables.

This is a larger refactor than the TopUpNet callback; schedule it separately.

### 6.2 `biller-integration → payments` coupling is real but acceptable

`BillerIntegrationModule` imports `PaymentsModule` so `NetCoBatchWorker` can
apply outcomes through `BillerOutcomeHandler`, and injects
`PAYMENT_QUERY_PORT` and `CATALOG_QUERY_PORT`. This is the precedent for putting
the TopUpNet callback in biller-integration: the direction is already allowed
and there is no cycle. Do not "fix" it by making payments import adapters.

### 6.3 The adapter factory has no consumer

`BILLER_ADAPTER_FACTORY` is registered and exported, but no module injects it.
Consequence: today the outbound `pay()` path of every adapter (including
TopUpNet) is only exercised by tests. The create-payment orchestrator is the
missing owner. When it lands, it belongs in payments' `application/` and should
inject the factory through its public token.

### 6.4 Notifications is wired but inert; payments duplicates its view type

`NotificationsModule` is imported by `AppModule` and provides templates,
repository and stub channel adapters, but no consumer reads
`payment.completed`/`payment.failed` from the outbox. Consequently
`GetPaymentByReferenceService` always returns `notifications: []`, and
`payments/application/payment-query.port.ts` declares its own
`NotificationView`/`NotificationStatus` types instead of using the
notifications module's public surface. This is a contract-drift risk, not a
correctness bug today.

### 6.5 Provider configuration is scattered

TopUpNet-related environment variables currently live in three places:
`topupnet.config.ts` (base URL, callback URL, timeout),
`config/env.validation.ts` + `payments` (callback secret), and
`reconciliation/config` (settlement base URL). Consider a single
`biller-integration` config surface per provider, with reconciliation consuming
the settlement source from there.

### 6.6 Architecture test coverage gap

`test/architecture-boundaries.spec.ts` enforces:

- feature modules under `src/modules`;
- `domain` framework-free; `application` free of Nest/Drizzle/pg;
- `infrastructure` throws domain errors, not HTTP exceptions;
- cross-module imports target `<module>/index.js`;
- schemas live under `infrastructure`;
- messaging/database import rules.

It does **not** enforce "biller-specific identifiers live only in
biller-integration". A rule such as "the tokens `ELECTROCO`, `AQUACO`,
`TOPUPNET`, `NETCO` may not appear under `src/modules/*` outside
`biller-integration`" would have caught §5 and §6.1 (and currently fails
because of reconciliation, which is useful signal). Add it once §6.1 is
scheduled, or scope it to `payments` first to lock in the callback move.

---

## 7. Prioritized recommendations

| Priority | Action | Outcome | Status |
| --- | --- | --- | --- |
| P0 | Move TopUpNet callback controller/schema/provider mapping to biller-integration; keep a generic `ApplyBillerCallbackService` + outcome handler in payments | Restores N-05 for the async path; payments stops knowing a biller | Done (W1) |
| P0 | Move `TOPUPNET_CALLBACK_SECRET` into TopUpNet config; keep `rawBody` enabled | One owner for provider credentials | Done (W1) |
| P1 | Add a contract test for the inbound callback alongside `test/contracts/topupnet-*` | Same evidence standard as outbound adapters | Done (W5) |
| P1 | Move per-biller settlement adapters/URLs behind a biller-integration settlement source | Removes the second N-05 violation | Done (W2) |
| P2 | Build `POST /v1/payments` orchestrator in payments; inject `BILLER_ADAPTER_FACTORY` and `IdempotencyService` | Completes the payment flow and makes adapters reachable | Deferred (feature pass) |
| P2 | Wire a notifications consumer on the outbox and remove the duplicated notification view types | Payments stops owning a stub contract | Types deduplicated in W4; outbox consumer deferred |
| P3 | Extend `architecture-boundaries.spec.ts` with provider-token ownership | Prevents regression | Done (W5) |

---

## 8. Verification checklist

```sh
pnpm --filter api test
pnpm --filter api lint
pnpm --filter api build
pnpm exec vitest run --config ./vitest.config.e2e.ts test/payment-outcome.e2e-spec.ts
pnpm exec vitest run --config ./vitest.config.e2e.ts test/payment-lookup.e2e-spec.ts
```

For the callback move specifically:

- `payments` unit tests for `BillerOutcomeHandler` must stay green unchanged.
- `test/payment-outcome.e2e-spec.ts` already proves concurrent duplicate
  callbacks capture a hold and publish/audit only once; keep it as the
  regression guard.
- Add a controller-level test in biller-integration for invalid/missing
  signature, malformed payload, unknown reference, wrong biller, wrong amount,
  duplicate event.
- `test/architecture-boundaries.spec.ts` should stay green; consider the new
  provider-token rule described in §6.6.
