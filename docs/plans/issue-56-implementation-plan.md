# Issue #56 — ElectroCo payment happy path: implementation plan

- **Status:** Approved. Implementation is authorized and tracked in section 12.
- **Scope:** One successful customer-initiated ElectroCo payment from payment creation through `COMPLETED`, with committed wallet hold before the biller `pay` call, immutable ledger consistency, audit persistence, and a real-PostgreSQL integration test.
- **Baseline investigated:** repository state on branch `feat/bill-inquiry-55` (includes Issue #55 and ADR 0018). Existing #55 behavior is treated as complete.
- **Evidence labels used below:**
  - **[Verified]** observed directly in the repository;
  - **[Proposed]** design choice for #56, not yet implemented;
  - **[Assumption]** needs product/architecture confirmation before code.

The most important finding is that the planned `POST /v1/payments` body `{ inquiryId }` cannot work with the implemented stateless inquiry. Payment creation must receive the biller service codes and customer inputs again, revalidate them, obtain a fresh biller amount, calculate the fee, and enforce catalog limits. `inquiryId` cannot be a stored quote reference unless #55 is reopened.

---

## 1. Issue understanding

### Goal

A customer requests payment for an ElectroCo bill. The system must:

1. accept and validate the payment request under an authenticated customer and idempotency key;
2. resolve the active catalog service and customer inputs;
3. obtain the bill amount and fee without trusting client-supplied amounts;
4. create a payment through the existing `Payment` aggregate and Drizzle repository;
5. hold the full customer charge (`bill amount + fee`) in the wallet ledger;
6. commit the payment at `SENT_TO_BILLER` together with the hold and its audit row;
7. only after that commit invoke the ElectroCo adapter's `pay` method, with no database transaction open;
8. handle the confirmed result through the existing `BillerOutcomeHandler`, which captures the hold, moves the payment to `COMPLETED`, records audit, and enqueues `payment.completed` in one transaction;
9. return the completed payment, and replay the same result for a duplicate idempotent request without a second payment, hold, or biller call.

### Strictly out of scope

- insufficient funds and other rejection behavior;
- biller refusal and hold release;
- timeout/`UNKNOWN`, requery, callbacks, reconciliation, and refunds;
- agent-on-behalf-of-customer payments and commission payout (the planned `/v1/agent/payments` route);
- crash recovery, compensation jobs, or retry of interrupted requests;
- new notification or queue consumers;
- changing #55's stateless inquiry endpoint or persisting inquiry quotes.

The success path must still be guarded so that no non-`PAID` biller result can be recorded as `COMPLETED`. Failure/timeout outcome mapping is deliberately left to its dedicated issue; this restriction must be explicit in code review and in the endpoint's rollout status.

### Scope boundary: customer-initiated payment

[Proposed] #56 accepts the existing customer route (`Customer` role) only. FR-9 describes a customer paying their own bill, and the planned OpenAPI already separates the agent route. The customer supplies the paying account (`sub`) as `customerId`, has no agent wallet, and therefore has **zero agent commission** in this slice.

This avoids a latent defect in a naive implementation: `FeeCalculationService` always returns `commission = 40% of effective fee`, but `captureHold` rejects a positive commission without an `AGENT` wallet (`AGENT_WALLET_NOT_FOUND`). A customer payment must store `commission = 0.00` and credit the full fee to the platform. The agent commission rule remains for the agent route, which is out of scope.

### Required request contract decision

[Verified] Current #55 behavior:

- `BillInquiryService` returns a random `inquiryId` and `expiresAt` (30 seconds), but persists no quote, inputs, fee, or biller reference.
- `bill.inquiry.completed` audit contains amounts and codes, never customer inputs.
- `PaymentRequest` in `docs/roadmap/openapi.planned.yaml` currently requires only `inquiryId`.
- ADR 0018 explicitly rejected storing inquiry quotes and assigned payment-time revalidation and min/max enforcement to payment creation.

[Proposed] Replace the inquiry-reference-only request with a fresh-quote request:

```json
{
  "billerCode": "ELECTROCO",
  "serviceCode": "postpaid",
  "customerInputs": {
    "meterNumber": "10000001"
  },
  "inquiryId": "optional-correlation-uuid"
}
```

- `billerCode`, `serviceCode`, and `customerInputs` are required and strictly validated.
- `inquiryId` is optional and, if present, is correlation metadata only. It is never trusted as proof of amount, expiry, or prior validation and is not required to persist on the payment.
- No client-supplied amount, fee, total, or commission field is accepted.
- The server re-runs catalog input validation, a fresh biller inquiry, fee calculation, and catalog min/max enforcement.
- The request hash for idempotency is over the semantic fields (`billerCode`, `serviceCode`, canonicalized `customerInputs`); including or omitting the correlation-only `inquiryId` does not change the payment intent (approved).

This is the only plan item that changes the previously planned public contract. It does not reopen #55 code.

---

## 2. Repository investigation

### Verified facts

| Area | Observation | Consequence for #56 |
|---|---|---|
| Payment lifecycle | `Payment.create` starts at `INITIATED`, version 0. Status changes only via `Payment.apply` and `PAYMENT_TRANSITIONS`. Successful sequence is `INITIATED -> FUNDS_HELD -> SENT_TO_BILLER -> COMPLETED`. | The orchestrator owns the first two transitions and dispatch; it must not bypass the aggregate or transition table. |
| Payment persistence | `DrizzlePaymentRepository.create(payment)` exists and inserts the row plus history. `save(payment, expected)` updates only on matching version and status and appends history. | Creation can reuse the repository; there is no existing creation service or endpoint. |
| Payment schema | `payments.payment` has no `service_id` and no `currency` column. Amounts are `numeric(19,2)`, status is constrained, version is `bigint`. | Persisting the chosen service needs a migration. Currency remains derived (currently EGP); a separate currency column is unnecessary. |
| Payment module | `PaymentsModule` currently composes query, idempotency, callback, and `BillerOutcomeHandler`. It does not import `BillerIntegrationModule`. | Putting a biller-calling orchestrator directly in `PaymentsModule` would create a module cycle because `BillerIntegrationModule` already imports `PaymentsModule`. |
| Outcomes | `BillerOutcomeHandler.applyBillerOutcome` accepts `COMPLETED`/`FAILED` from `SENT_TO_BILLER` or `UNKNOWN`. On `COMPLETED`, one transaction locks the payment, saves `COMPLETED`, captures the hold with the same transaction, writes `payment.outcome.applied`, and enqueues `payment.completed`. | Reuse this handler as the only completion path. It must receive a payment that is already committed as `SENT_TO_BILLER`. |
| Outcome transaction | `DrizzlePaymentOutcomeTransaction` passes an opaque transaction into `DrizzlePaymentRepository`, the audit factory, and the outbox writer. Settlement uses `WALLET_HOLD_PORT.captureHold(..., { transaction })`. | Completion is already atomic and needs no parallel implementation. |
| Wallet hold | `WalletHoldPort.holdFunds(input)` has no outer-transaction option. `DrizzleWalletLedgerRepository.holdFunds` always opens its own `db.transaction`, checks available balance under a wallet row lock, inserts the hold, two ledger entries, and `wallet.hold.succeeded` audit. | A payment row and its hold cannot currently commit atomically. `holdFunds` must accept an opaque caller transaction, as capture/release already do. |
| Hold storage | `wallet.holds.payment_id` is unique. Hold ledger reference is `hold:<paymentId>` and capture reference is `capture:<paymentId>`. Ledger entries are immutable and each transaction is zero-sum. | Payment creation must use the payment ID as the hold identity and amount = payment total. Replays must remain harmless. |
| Capture settlement | Customer `HELD` is debited for the full hold. Biller clearing gets `billAmount`; platform gets `fee - commission`; an agent wallet, if any, gets `commission`. Positive commission requires an existing `AGENT` wallet. | For a customer payment with fee 2.50, commission must be 0.00 and platform receives 2.50. |
| Fee calculation | `FeeCalculationService` uses policies and promotions with exact `Money`, rounds to 2 decimals, and returns `effectiveFee` and a computed `commission` (40% of fee). | Reuse it for the effective fee, but derive payment commission from the customer/agent context rather than blindly copying the quote's commission. |
| Catalog | `CatalogInputValidationPort.validateInputsByCode` returns `PayableServiceView` including `serviceId`, biller id/code, category, min/max, and fields. | It supplies the authoritative service metadata for the payment row, limits, and fee category. |
| Biller integration | `BILLER_ADAPTER_FACTORY.forCode` returns the canonical adapter. `BillerPaymentRequest` contains `reference`, input map, bill `amount` (not total), and optional `billRef`. ElectroCo v1 sends `reference`, `meterNumber`, and `amount`. | The orchestrator must use only the canonical adapter port; no ElectroCo-specific code belongs outside `biller-integration`. The biller is paid only the bill amount, while the wallet holds bill + fee. |
| Adapter result | Canonical results are `PAID`, `REFUSED`, `ACCEPTED_PENDING`, or `TIMEOUT`. `PAID` includes `billerReference`. | Only `PAID` maps to a `COMPLETED` outcome in this slice. The sync outcome should carry the canonical biller reference and source `SYNC`. |
| Audit | `DrizzleAuditTransactionFactory.forTransaction(tx)` writes audit rows in the caller's transaction. Existing actions written on this path are `wallet.hold.succeeded`, `wallet.hold.captured`, and `payment.outcome.applied`. | Hold/capture/outcome audit must commit or roll back with their financial transaction. No new audit action is necessary for the happy path. |
| Outbox | `BillerOutcomeHandler` enqueues `payment.completed` with deterministic message id `payment-completed:<paymentId>` in the outcome transaction. | Completion event is atomic with capture. Creation does not need an outbox event in this slice. |
| Idempotency | `IdempotencyService.run` atomically claims `(userId, key)`, hashes the request, waits/replays completed responses, and releases the key if the handler throws. `DrizzleIdempotencyStore` persists the final response. | Wrap the whole create-payment handler. A completed duplicate must not reach catalog validation, inquiry, creation, or `pay`. |
| #55 inquiry | The inquiry endpoint is stateless, returns a random UUID quote, and does not persist inputs or amounts. | See section 1: payment needs inputs/codes again. |
| Schema history | ADR 0014 explicitly records that payment creation (#56) will add `service_id`; current payment lookup returns `service: null`. | Add nullable `service_id` now for historical service identity; do not attempt a risky backfill. |
| Test infrastructure | `startPostgresTestDatabase` starts a real PostgreSQL container and applies Drizzle migrations. Existing e2e tests use the real Nest module with real Postgres and a fake biller port. | Reuse the container helper. For the main #56 test, do **not** substitute a fake biller port; use the real ElectroCo mock and real adapter. |
| ElectroCo mock | `apps/mock-billers` exports `createMockBillers(cfg)`, supports port 0, real HTTP v1/v2 routes, an SQLite DB, and behavior injection with `delay_ms`/`delay_mode`. The mock inserts its payment row before an `after` delay and only writes `request_log` on response finish. | Start the real mock in-process. A delayed `after` behavior keeps the real HTTP call in flight after the mock accepted the payment. Observe the mock DB (not `request_log`) to detect the pause, then inspect Postgres from an independent connection. |

### Existing code that should not be duplicated or replaced

- `Payment.apply`, `PAYMENT_TRANSITIONS`, and `PaymentTrigger`.
- `DrizzlePaymentRepository`.
- `DrizzlePaymentOutcomeTransaction`, `BillerOutcomeHandler`, and `PAYMENT_OUTCOME_HANDLER`.
- `WalletHoldPort` hold/capture primitives, system-wallet creation, immutable ledger transactions, and hold idempotency.
- `FeeCalculationService`.
- `CatalogInputValidationPort`.
- `BILLER_ADAPTER_FACTORY` and the ElectroCo adapter.
- `IdempotencyService` and `DrizzleIdempotencyStore`.
- Audit transaction factory and outbox writer.

---

## 3. Current architecture and proposed module boundary

### Current dependency direction

```text
AppModule
  ├─ PaymentsModule
  │    ├─ AuditModule, OutboxModule, WalletsModule, BillerCatalogModule
  │    ├─ BillerOutcomeHandler / outcome transaction
  │    ├─ IdempotencyService
  │    └─ payment query controllers
  ├─ BillerIntegrationModule
  │    ├─ imports PaymentsModule
  │    └─ exports only BILLER_ADAPTER_FACTORY (+ settlement source registry)
  └─ BillInquiryModule
       ├─ imports BillerIntegrationModule, BillerCatalogModule, FeesModule
       └─ composes public ports without owning payment/wallet state
```

[Verified] `BillerIntegrationModule` imports `PaymentsModule`, so `PaymentsModule` cannot import `BillerIntegrationModule` for adapter access without a cycle.

### Proposed #56 composition

[Proposed] Add a small feature module `apps/api/src/modules/payment-orchestration` that composes existing public ports:

```text
PaymentOrchestrationModule
  imports:
    PaymentsModule            (creation transaction port, outcome handler, idempotency)
    WalletsModule             (wallet lookup, WALLET_HOLD_PORT)
    BillerCatalogModule       (CATALOG_INPUT_VALIDATION_PORT)
    FeesModule                (FeeCalculationService)
    BillerIntegrationModule   (BILLER_ADAPTER_FACTORY)
  owns:
    CreatePaymentService      (use-case orchestration; no Drizzle imports)
    payment-creation controller and request schema
    payment reference generator
```

`PaymentOrchestrationModule` has no database schema of its own and no direct infrastructure imports. It does not import `BillerCatalogModule`'s or `WalletsModule`'s Drizzle classes. `PaymentsModule` remains unaware of biller providers.

### New payment persistence port inside `PaymentsModule`

The orchestrator needs to create/update the payment row inside the same database transaction as the wallet hold. Add a `PAYMENT_CREATION_TRANSACTION_PORT` owned by `payments`:

```text
PaymentCreationTransactionPort.run(work)
  opens one database transaction; while open, provides:
    - transaction: opaque handle passed to WALLET_HOLD_PORT.holdFunds
    - payments:
        create(Payment): Promise<void>
        save(Payment, expected: { version, status }): Promise<boolean>
    - returns only after COMMIT (or throws after ROLLBACK)
```

[Proposed] `DrizzlePaymentCreationTransaction` implements this port in `payments/infrastructure`, constructing a transaction-bound `DrizzlePaymentRepository`. It exports only the port/token through `payments/index.ts`. The orchestrator never imports Drizzle or `Database`.

[Proposed] `WalletHoldPort.holdFunds(input, options?)` and `WalletHoldService.holdFunds(input, options?)` gain the same optional opaque `WalletHoldTransaction` already used by capture and release. `DrizzleWalletLedgerRepository.holdFunds` must use a transaction helper so that:
- without options, behavior is unchanged (own transaction, commit on return);
- with options, it runs inside the caller's transaction, including its wallet lock, available-balance check, hold insert, ledger entries, and `wallet.hold.succeeded` audit;
- no nested transaction or separate commit occurs.

### Lock order

Creation transaction: insert/lock the new payment row, then lock the customer wallet row and insert the hold.

Outcome transaction: lock the payment row, then lock wallet rows and the hold row.

Both follow `payment row -> wallet rows -> hold row`, matching ADR 0008/0013 and avoiding a new deadlock direction.

### Response and service metadata

- [Approved] Persist `service_id` as nullable on `payments.payment`; new payments always set it. Existing rows stay `NULL`. Add the column via a reviewed Drizzle migration, with a cross-schema FK to `catalog.biller_services(id)`. Do not add a currency column.
- [Approved] `Payment` gains optional immutable `serviceId`; existing constructors/fixtures without it remain valid. `toPaymentRow`/`toSnapshot` include it when present.
- [Approved] The create response returns the persisted payment facts needed by the caller (id, reference, biller/service codes, amount, fee, total, currency `EGP`, status `COMPLETED`, biller reference) and never returns customer inputs or internal wallet/system-wallet details. The customer response omits `commission`; commission is zero on this slice. The planned OpenAPI `Payment` object is aligned with this contract.

---

## 4. Execution sequence

### Preconditions

- Authenticated customer (`sub` is the customer account id, role `Customer`).
- Required `Idempotency-Key` header.
- Active catalog biller/service and valid customer inputs.
- Customer wallet exists and has sufficient available balance (insufficient-funds handling is out of scope but must prevent a hold and a biller call).

### Step-by-step

1. **Validate HTTP input.** Strictly parse the body: required `billerCode`, `serviceCode`, string map `customerInputs`; optional `inquiryId` correlation only. Reject unknown fields and client-provided money fields.
2. **Claim idempotency.** Key is `(authenticated account id, Idempotency-Key)`. The request hash is a canonical SHA-256 over the semantic request. `IdempotencyService.run` executes the handler only for the first owner. Completed duplicates return the stored response immediately.
3. **Validate catalog.** Call `CATALOG_INPUT_VALIDATION_PORT.validateInputsByCode(billerCode, serviceCode, customerInputs)`, obtaining the active `PayableServiceView` (`serviceId`, `billerId`, `billerCode`, `serviceCode`, category, min/max). No biller call occurs for invalid/disabled services.
4. **Obtain a fresh quote.** Resolve the adapter through `BILLER_ADAPTER_FACTORY.forCode(service.billerCode)` and call `adapter.inquire({ inputs: customerInputs })`. This is an external call with no payment or hold transaction open. It is a re-quote, not the payment dispatch.
   - For the success path require `FOUND`.
   - Enforce the fresh bill amount against catalog `minAmount`/`maxAmount` using `Money`, not floating point.
5. **Calculate fee and payment amounts.** Call `FeeCalculationService.calculate({ billerId, category, amount })`. Use its `effectiveFee`; for a customer payment set `commission = 0.00`. Compute `total = amount.add(effectiveFee).round(2)`. Generate a unique payment reference. Build `Payment.create` with:
   - `customerId = authenticated account`;
   - `billerId = service.billerId`;
   - `serviceId = service.serviceId`;
   - `amount = bill amount`, `fee = effective fee`, `commission = 0.00`, `total = bill + fee`;
   - no `agentId`/`agentWalletId`;
   - no raw customer input in `billAccountRef` (recommended: `null`).
6. **Resolve the customer wallet.** Use the public `WalletLedgerService.getWallet(accountId)`/equivalent public port to obtain the customer wallet id. Failure to find it is outside the happy path and must occur before any payment/hold write.
7. **Commit the creation/hold/dispatch-intent transaction (Transaction A).** Run `PAYMENT_CREATION_TRANSACTION_PORT.run(...)`:
   1. `payments.create(payment)` inserts the `INITIATED` row at version 0 (the row is not visible before commit).
   2. Call `WALLET_HOLD_PORT.holdFunds({ paymentId, walletId, amount: payment.total.toFixed(2), actorId, actorType: 'USER', correlationId: payment.id }, { transaction })`. This locks the wallet, checks available funds, creates the `ACTIVE` hold, posts the zero-sum hold ledger pair with reference `hold:<paymentId>`, and records `wallet.hold.succeeded` in the same transaction.
   3. Apply `FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE` through `Payment.apply`, save with expected `(version 0, INITIATED)` -> persisted `FUNDS_HELD` version 1 and history row 1.
   4. Apply `REQUEST_SENT_TO_BILLER` through `Payment.apply`, save with expected `(version 1, FUNDS_HELD)` -> persisted `SENT_TO_BILLER` version 2 and history row 2.
   5. Commit. If any step fails, rollback removes the payment row, hold, ledger entries, and hold audit together; `adapter.pay` is never called.
8. **Dispatch the biller payment outside every transaction.** Only after `run(...)` has resolved successfully, call the resolved adapter's `pay` with the canonical request:
   ```text
   reference: payment.reference
   inputs: customerInputs              // held only in memory
   amount: payment.amount              // bill amount, NOT total
   billRef: fresh inquiry billRef if present
   ```
   No database transaction is open and no wallet/payment row lock is held. The request reaches the actual ElectroCo mock/API. Customer inputs are not logged or audited.
9. **Handle the confirmed outcome (Transaction B).** For a `PAID` result, call `BILLER_OUTCOME_HANDLER.applyBillerOutcome` once with:
   ```text
   {
     paymentId, reference,
     status: 'COMPLETED',
     source: 'SYNC',
     metadata: { billerReference: result.billerReference }
   }
   ```
   Do not pass biller-reported money amounts; the handler falls back to the persisted payment amounts. Verify the result is `APPLIED` with current status `COMPLETED`. That existing handler opens the sole outcome transaction:
   - locks the payment row (now `SENT_TO_BILLER`, version 2);
   - applies `BILLER_CONFIRMED` and saves `COMPLETED` version 3 with history row 3;
   - calls `captureHold` with the same transaction, which converts the `ACTIVE` hold to `CAPTURED`, writes the immutable capture ledger entries and `wallet.hold.captured` audit;
   - writes `payment.outcome.applied` audit;
   - enqueues `payment.completed` with message id `payment-completed:<paymentId>`;
   - commits all of it together.
10. **Return result.** Build the safe `200` payment response from the committed payment and outcome result and return it to the idempotency wrapper, which stores it as the completed response for the key. No second financial write happens here.

### Why `SENT_TO_BILLER` is in Transaction A

The durable intent to dispatch and the funds reservation must both be true before any HTTP request leaves the process. Committing them together eliminates a window where funds are held but the payment state was never advanced, or vice versa. The intermediate `INITIATED` and `FUNDS_HELD` states are logical states recorded in `payment_history` inside the transaction, not separately committed snapshots. This is consistent with the aggregate and transition table; the test proves the externally required invariant (hold committed and no transaction open before the biller call).

### Non-`PAID` result guard

[Proposed] The orchestrator maps only canonical `PAID` to a `COMPLETED` outcome. For `REFUSED`, `TIMEOUT`, or `ACCEPTED_PENDING`, it must not call capture/`COMPLETED`; their handling is outside #56 and must be implemented before the route is enabled for those outcomes. Do not treat an unknown/non-PAID result as success or silently release funds.

---

## 5. Transaction-boundary proof

### Transaction A — creation, hold, and dispatch intent

- Single PostgreSQL transaction via `PAYMENT_CREATION_TRANSACTION_PORT`.
- Writes: `payments.payment` (initial row), `payment_history` rows 1 and 2, `wallet.holds` (`ACTIVE`), `wallet.ledger_transactions`/`ledger_entries` for `hold:<paymentId>`, and `audit.audit_log` (`wallet.hold.succeeded`).
- External calls inside this transaction: **none**.
- The wrapper returns to the orchestrator only after `COMMIT`; the wallet row lock and payment row lock are released at commit.

### External gap — ElectroCo `pay`

- No Drizzle transaction, no checked-out unit of work, and no wallet/payment lock is held by the orchestrator while awaiting `adapter.pay`.
- The hold, ledger entries, audit row, and payment `SENT_TO_BILLER` row are already committed, so another database connection can see them during the biller call.
- The biller receives the payment reference only after this commit.

### Transaction B — outcome, capture, audit, outbox

- Existing `DrizzlePaymentOutcomeTransaction` / `BillerOutcomeHandler` opens the only transaction after the biller result.
- Writes: payment row `COMPLETED` v3, history row 3, hold `CAPTURED`, capture ledger entries `capture:<paymentId>`, `wallet.hold.captured` and `payment.outcome.applied` audits, and the `payment.completed` outbox row.
- All commit or roll back together. No biller or other external call occurs in this transaction.

### How the integration test proves both requirements

While the real ElectroCo `pay` request is paused in the mock after it accepted the payment:

1. A separate PostgreSQL connection (not the app pool) sees the committed payment row (`SENT_TO_BILLER`, version 2), both history rows, the `ACTIVE` hold, the two hold ledger entries, updated wallet balances, and `wallet.hold.succeeded`.
2. The same separate connection executes `SELECT ... FOR UPDATE NOWAIT` against the payment row, customer wallet row, and hold row. Success proves the creation transaction no longer holds any of those row locks. If Transaction A were still open, these probes would fail with lock-not-available and the already-uncommitted rows would not be visible to the observer.
3. The payment HTTP promise is asserted still pending, and the mock's SQLite payment row exists, proving the adapter is inside the external call at that instant.
4. Under PostgreSQL READ COMMITTED, visibility on the independent connection is proof of commit; no transaction is needed on the app connection for the observation.

The test does not use sleeps as its observation trigger: it polls the mock's real SQLite DB for the accepted payment row after setting a deterministic `after` delay (below the adapter timeout). The delay provides a generous observation window; if the response ever finishes before the probes, the test fails rather than giving a false pass.

---

## 6. Integration-test design

### Main test: real happy path (`payment-happy-path.e2e-spec.ts`)

Use existing infrastructure and production wiring; do not mock the orchestrator, Drizzle repositories, transactions, wallet ledger, fee service, or biller port.

**Harness**

1. Start PostgreSQL with `startPostgresTestDatabase({ migrationsFolder: .../drizzle })` (real container, real migrations including the new one).
2. Start the real ElectroCo mock programmatically with `createMockBillers`:
   - temporary SQLite `dbPath`, `seedOnStart: true`, `billMode: 'consumable'`;
   - `bindHost: '127.0.0.1'`, all ports `0` (ephemeral);
   - `electrocoDelayMs: 0`/delay scale neutral, `requestLog: 'all'`, no control token unless desired.
   - Read the actual `ports.electroco` and `ports.control` after startup.
3. Set test environment before creating Nest module: `DATABASE_URL` to the container; `ELECTROCO_BASE_URL=http://127.0.0.1:<electroco port>`; `ELECTROCO_API_VERSION=v1`; `ELECTROCO_TIMEOUT_MS=10000` (well above the injected pause). Point other biller URLs at harmless configured local values if required by config validation.
4. Boot the real `AppModule` through Nest testing, following `bill-inquiry.e2e-spec.ts` bootstrap conventions. Do **not** override `BILLER_ADAPTER_FACTORY`, payment repositories, wallet port, transaction ports, or outcome handler. Start an HTTP listener on `127.0.0.1` with port 0 so a real pending `fetch` can be observed.
5. Obtain a real customer bearer token from the app's `TokenService` (as existing e2e tests do).

**Database and mock setup**

- Insert a customer account and catalog rows via SQL/fixture patterns: active ElectroCo biller, active `postpaid` service (ELECTRICITY, min `5.00`, max `500.00`, meter field pattern `^\d{8}$`), and active fixed EGP fee policy `2.50` for ELECTRICITY; no promotion.
- Create the customer wallet and an opening balance of `1000.00` using real production ledger/wallet services (or the same balanced ledger SQL used by existing wallet tests). Assert starting available `1000.00`, held `0.00`.
- Use seeded ElectroCo bill meter `10000001` (mock seed: `350.00` EGP) so the expected bill is `350.00`, fee `2.50`, total `352.50`.
- Configure the mock control API behavior for ElectroCo `operation: 'pay'`, `account_ref: '10000001'`, `delay_mode: 'after'`, and a pause of ~5,000 ms. (Keep it safely below `ELECTROCO_TIMEOUT_MS`.) The mock inserts its payment row and then pauses before replying. Inquiry behavior is unaffected.
- Optionally call `POST /v1/payments/inquiries` first with the real mock to obtain a real `inquiryId` and confirm the quote; then send payment with the same codes/inputs. The payment path still re-inquires.

**Payment request and in-flight proof**

1. Send `POST /v1/payments` with `Authorization`, `Idempotency-Key`, and the fresh-quote body. Do not await the response yet.
2. Poll the mock's exposed SQLite DB (via `instance.db`) for an ElectroCo `payments` row matching `account_ref = '10000001'`; capture its `reference`. Do not use `/__control/requests`, because it logs on response finish.
3. While the HTTP response is still pending, open a dedicated observer `pg.Pool`/client separate from both the app pool and `testDb.pool`. Assert:
   - payment row by reference: `SENT_TO_BILLER`, version 2, amount `350.00`, fee `2.50`, commission `0.00`, total `352.50`, no biller reference yet (or before response);
   - history rows exactly v1 `INITIATED -> FUNDS_HELD`, v2 `FUNDS_HELD -> SENT_TO_BILLER`;
   - hold: `ACTIVE`, amount `352.50`;
   - ledger transaction `hold:<paymentId>` contains the two expected entries, sum zero;
   - customer balances: available `647.50`, held `352.50`, total `1000.00`;
   - audit row `wallet.hold.succeeded` with payment id/wallet/amount;
   - no capture ledger transaction, no `CAPTURED` hold, no `payment.completed` outbox row yet;
   - `FOR UPDATE NOWAIT` lock probes on the payment, customer wallet, and hold rows all succeed;
   - the payment HTTP promise is still unsettled.
4. Await the payment HTTP response and assert `200`/completed response with the expected values, including biller reference.

**Final persistence assertions (independent connection)**

- Payment `COMPLETED`, version 3, `biller_reference` matches the mock response; history has the third row `SENT_TO_BILLER -> COMPLETED` and no failure states.
- Hold `CAPTURED` with `captured_at` set.
- Ledger: hold pair remains immutable; capture transaction `capture:<paymentId>` has zero-sum entries:
  - customer wallet `-352.50` HELD/CHARGE;
  - biller clearing wallet `+350.00` AVAILABLE/CHARGE;
  - platform fee wallet `+2.50` AVAILABLE/FEE_INCOME;
  - no commission entry/agent wallet.
- Customer final balances: available `647.50`, held `0.00`, total `647.50`; system wallet balances as above.
- Audit contains exactly the expected happy-path actions for the entity/payment correlation: `wallet.hold.succeeded`, `wallet.hold.captured` (with bill/fee/platform fee/commission 0/agent null), and `payment.outcome.applied` (source `SYNC`, previous `SENT_TO_BILLER`, current `COMPLETED`, version 3, applied transitions 1, biller reference).
- Outbox has one `payment.completed` row with `payment-completed:<paymentId>` and total `352.50`/biller reference.
- Mock received exactly one ElectroCo pay request for this reference with amount `350.00` and meter `10000001`; request log (available after finish) confirms one POST. No duplicate mock payment.

**Idempotency assertion**

Send the same request again with the same key and semantic body. Assert:
- response equals the first completed response (status/body), no error;
- payment count for customer/period is unchanged; no new hold/ledger/audit/outbox rows;
- mock pay count and request count are unchanged; no new inquiry/pay calls.

### Test doubles policy

- No repository, transaction, wallet, fee, audit, outbox, or orchestrator mocks in this main test.
- The in-process ElectroCo mock is the actual mock server required by the issue; its SQLite DB is used only as the test's real mock control/observation surface.
- Unit tests may use in-memory ports for ordering/mapping, but they do not replace the PostgreSQL integration proof.

---

## 7. Expected financial results

Use the seeded ElectroCo meter `10000001` and fixed ELECTRICITY fee policy:

| Value | Amount |
|---|---:|
| Bill amount | `350.00` EGP |
| Effective service fee | `2.50` EGP |
| Commission (customer payment) | `0.00` EGP |
| Platform fee (fee - commission) | `2.50` EGP |
| Total held / customer charge | `352.50` EGP |

Assume opening customer wallet available balance `1000.00` EGP, held `0.00`.

### Payment transitions

| Version | Status | From | Trigger |
|---:|---|---|---|
| 0 (row inserted, not separately visible) | `INITIATED` | — | create |
| 1 | `FUNDS_HELD` | `INITIATED` | `FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE` |
| 2 | `SENT_TO_BILLER` | `FUNDS_HELD` | `REQUEST_SENT_TO_BILLER` |
| 3 | `COMPLETED` | `SENT_TO_BILLER` | `BILLER_CONFIRMED` |

Persisted history has three rows (versions 1, 2, 3). The payment row ends with `amount=350.00`, `fee=2.50`, `commission=0.00`, `total=352.50`, status `COMPLETED`, and the biller reference.

### Customer wallet balances

| Moment | Available | Held | Total |
|---|---:|---:|---:|
| Opening | `1000.00` | `0.00` | `1000.00` |
| During biller call (after Transaction A) | `647.50` | `352.50` | `1000.00` |
| After capture/COMPLETED | `647.50` | `0.00` | `647.50` |

The total drops only when the held amount becomes the final charge; available never goes below zero.

### Ledger transactions

`hold:<paymentId>` (hold, both entries on customer wallet):

- `-352.50` `AVAILABLE` / `HOLD`
- `+352.50` `HELD` / `HOLD`
- sum `0.00`

`capture:<paymentId>` (capture, three entries):

- customer wallet: `-352.50` `HELD` / `CHARGE`
- biller clearing (`biller:<billerId>`): `+350.00` `AVAILABLE` / `CHARGE`
- platform fee (`platform:fee`): `+2.50` `AVAILABLE` / `FEE_INCOME`
- sum `0.00`

All calculations use `Money` decimal strings and PostgreSQL `numeric`; no floating-point comparisons.

---

## 8. Audit expectations

[Proposed] Reuse existing audit actions; do not invent a parallel payment audit trail. `payment_history` is the lifecycle record, and these audit rows capture the financial side effects.

| Action | Transaction | Writer | Entity / actor | Key details |
|---|---|---|---|---|
| `wallet.hold.succeeded` | Transaction A | `holdFunds` audit factory bound to same tx | hold / authenticated customer (`USER`) | paymentId, walletId, amount `352.50`; correlationId paymentId |
| `wallet.hold.captured` | Transaction B | `captureHold` with outcome tx | hold / `system:biller-outcome` (`SYSTEM`) | paymentId, walletId, billerId, billAmount `350.00`, fee `2.50`, commission `0.00`, platformFee `2.50`, agentWalletId null |
| `payment.outcome.applied` | Transaction B | `BillerOutcomeHandler` via tx audit | payment / null actor, `SYSTEM` | outcomeStatus `COMPLETED`, source `SYNC`, previous `SENT_TO_BILLER`, current `COMPLETED`, version 3, appliedTransitions 1, billerReference, reason null |

- Audit rows must be visible during the biller call for the hold, but capture/outcome audit must not exist until after the biller confirms.
- All three commit/roll back with their business transaction (unlike #55 inquiry audit, which is deliberately non-blocking).
- No customer inputs (meter/account numbers), customer names, or raw biller payloads are written to audit, logs, idempotency storage, or payment `bill_account_ref` by this slice.

---

## 9. Proposed file impact

No dependencies or new frameworks are proposed. All paths below are proposed changes for implementation after approval; the only file created during planning is this plan.

### New files

| Path | Purpose |
|---|---|
| `apps/api/src/modules/payment-orchestration/payment-orchestration.module.ts` | Compose public payment/wallet/catalog/fee/biller ports; register controller and service. |
| `apps/api/src/modules/payment-orchestration/application/create-payment.service.ts` | Framework-free orchestrator: preflight quote, idempotency, creation transaction, post-commit `pay`, outcome handler, response. |
| `apps/api/src/modules/payment-orchestration/application/payment-creation.types.ts` | Request/result/internal quote types; no infrastructure imports. |
| `apps/api/src/modules/payment-orchestration/application/payment-reference.generator.ts` | Small generator port/implementation (UUID/date-based unique reference within 100 chars). |
| `apps/api/src/modules/payment-orchestration/api/payment-creation.controller.ts` | Auth/role-protected `POST /v1/payments`, required idempotency header, HTTP mapping. |
| `apps/api/src/modules/payment-orchestration/api/payment-creation.schemas.ts` | Strict request schema and safe response mapping/schema. |
| `apps/api/src/modules/payments/application/payment-creation.port.ts` | `PAYMENT_CREATION_TRANSACTION_PORT` and transaction-context/repository interface. |
| `apps/api/src/modules/payments/infrastructure/drizzle-payment-creation.transaction.ts` | Opens single Drizzle transaction and binds payment repository; returns after commit. |
| `apps/api/drizzle/<timestamp>_payment_service_id/migration.sql` (+ generated meta/journal updates) | Add nullable `payments.payment.service_id` (recommended FK) with no backfill; generated with drizzle-kit and reviewed. |
| `apps/api/test/payment-happy-path.e2e-spec.ts` | Main real PostgreSQL + real ElectroCo mock integration test, in-flight proof, final ledger/audit/outbox and idempotency assertions. |
| `apps/api/src/modules/payment-orchestration/application/create-payment.service.spec.ts` | Unit tests for non-`PAID` guard, amount/money calculations, and call ordering (optional complement to e2e). |
| `apps/api/test/helpers/` (only if needed) | Reusable mock-billers startup/mock DB query helper; prefer inline/local to test unless shared by another test. |
| `docs/adr/0019-payment-creation-happy-path.md` | Record fresh-quote request contract, customer commission rule, module boundary, and transaction split. |

### Modified files

| Path | Change |
|---|---|
| `apps/api/src/modules/payments/domain/payment.ts` | Optional immutable `serviceId` on props/snapshot/rehydrate/toSnapshot; validate/trim if present. Existing callers remain compatible. |
| `apps/api/src/modules/payments/infrastructure/payment.schema.ts` | Nullable `service_id` column (plain UUID in module schema; cross-schema FK in reviewed migration if approved). |
| `apps/api/src/modules/payments/infrastructure/drizzle-payment.repository.ts` | Persist/read `serviceId` in row/snapshot mappers. |
| `apps/api/src/modules/payments/payments.module.ts` | Register/export `PAYMENT_CREATION_TRANSACTION_PORT`; no biller-integration import. |
| `apps/api/src/modules/payments/index.ts` | Export the new port/token/types. |
| `apps/api/src/modules/wallets/wallet-ledger/application/wallet-hold.port.ts` | Add optional `WalletHoldTransaction` parameter to `holdFunds`. |
| `apps/api/src/modules/wallets/wallet-ledger/application/wallet-hold.service.ts` | Pass through outer transaction option while preserving validation/idempotency. |
| `apps/api/src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.ts` | Refactor `holdFunds` to use caller transaction when supplied; preserve standalone transaction behavior and audit-in-tx. |
| `apps/api/src/app.module.ts` | Import `PaymentOrchestrationModule`. |
| `apps/api/test/wallet-holds.e2e-spec.ts` | Add focused outer-transaction commit/rollback and audit atomicity coverage for `holdFunds`. |
| Existing payment tests that assert snapshots | Only if optional `serviceId` changes exact object comparisons; keep field omitted when absent to minimize churn. |
| `docs/roadmap/openapi.planned.yaml` | Update `POST /v1/payments` request schema/description to fresh quote fields and optional correlation `inquiryId`; align response fields/roles with the approved customer path. |
| `docs/design/pay-bill-sequence-diagram.mmd` (optional) | Only if documentation checks require the planned sequence to reflect the approved contract; do not expand scope otherwise. |

### Explicitly unchanged

- #55 `bill-inquiry` endpoint, service, rate limiter, audit shape, ADR 0018.
- `Payment` transition table, `BillerOutcomeHandler`, outcome transaction, outbox contract, fee formulas, ledger schema/hold semantics.
- No agent payment endpoint or commission payout in this change.
- No new package dependency or shared contract change unless the response schema requires an additive type (not expected).

---

## 10. Test plan

### TDD order

1. **Write the failing real-PostgreSQL integration test first** (`payment-happy-path.e2e-spec.ts`) against the proposed request contract. Initially it fails because `POST /v1/payments` and the orchestration/creation-port pieces do not exist (404/compile/wiring failure). Keep it real: real Postgres, real app modules, real adapter, real ElectroCo mock.
2. Add the strict request schema/controller/module skeleton and wire it so the test reaches orchestration and fails at the missing persistence/hold capability.
3. Write failing focused PostgreSQL tests for `holdFunds(input, { transaction })`:
   - when the caller commits, hold/ledger/audit are visible through a second connection;
   - when the caller rolls back, no hold/ledger/audit remains;
   - standalone `holdFunds` behavior and idempotent replay remain unchanged.
4. Add `service_id` migration/domain/repository mapping and update/add tests that a newly created payment persists the service id while legacy rows remain valid.
5. Add `PaymentCreationTransactionPort`/Drizzle implementation and tests proving payment row + hold + history commit or roll back together.
6. Implement the orchestrator success slice and outcome call; run the main e2e until green.
7. Add/complete idempotency replay assertion (same key/body no second payment/hold/inquiry/pay) and non-`PAID` guard unit test.
8. Update API contract/ADR, run formatting/lint/type checks and focused suites.

### Verification commands (for implementation phase; not run now)

- Focused new integration test: `pnpm --filter api test -- test/payment-happy-path.e2e-spec.ts` (or the repository's Vitest e2e script/filter convention).
- Focused wallet/payment e2e: `wallet-holds.e2e-spec.ts`, `payment-outcome.e2e-spec.ts`, existing payment lookup/bill inquiry tests.
- API type-check and lint, plus architecture boundary tests and contracts type-check if any contract file is touched.
- Optionally run the existing API unit/e2e suites after focused tests pass.

### Test quality rules

- Assert money as decimal strings/SQL numeric, never via `Number(...)` arithmetic.
- Do not assert only HTTP status; assert committed database rows, ledger sums, balances, audit, outbox, and mock call counts.
- Avoid `sleep` as proof: use mock control delay + mock DB row polling + independent connection probes.
- Each test owns isolated accounts/fixtures and wallet/reference state, and closes its HTTP listener, observer pool, mock instance, and Postgres container in `afterAll`.

---

## 11. Risks, edge cases, and mitigations

| Risk / edge case | Mitigation / decision |
|---|---|
| **Stateless inquiry vs planned `{ inquiryId }` contract** | Must approve fresh-quote request (section 1). Do not pretend an inquiry UUID is a durable quote or reopen #55 without explicit direction. |
| **Customer commission causes capture failure** | For customer payments set commission to `0.00`; use `FeeCalculationService.effectiveFee` and credit platform the full fee. Agent payout is separate. |
| **Circular Nest module dependency** | New `PaymentOrchestrationModule` composes `PaymentsModule` and `BillerIntegrationModule`; never import `BillerIntegrationModule` into `PaymentsModule`. |
| **Hold transaction stays open during HTTP call** | Creation transaction port returns only after commit; adapter call occurs after `await run(...)`; real-PG test uses visibility plus `FOR UPDATE NOWAIT` lock probes while the mock is paused. |
| **Nested transaction or audit outside caller tx** | `holdFunds` with outer transaction must execute on the supplied executor and use its audit factory; no `db.transaction` inside. Focused commit/rollback tests. |
| **Deadlock between creation and outcome locks** | Both take payment row before wallet rows; creation inserts/locks the new payment first. Keep wallet rows ascending in ledger lock helper. |
| **Crash after `SENT_TO_BILLER` commit but before/during biller call** | Durable `SENT_TO_BILLER` and active hold remain; recovery/requery is explicitly out of #56. Do not auto-release. Inputs are in memory only and not persisted, which limits automatic retry; future recovery needs a deliberate secure design. |
| **Idempotency store not atomic with completion** | Existing `IdempotencyService` stores the final response after the handler. A crash between `COMPLETED` commit and response storage could allow a duplicate key to execute again. Happy-path replay is covered; hardening this cross-transaction gap is a separate idempotency concern to note, not to silently redesign here. |
| **Handler failure after payment creation** | `IdempotencyService` releases the key on throw; payment/hold may remain as durable state. Outside success scope; must not be treated as success or automatically refunded. |
| **Non-`PAID` biller result** | Only map canonical `PAID` to `COMPLETED`; do not capture or mark completed for other results. Failure/timeout issues must land before exposing those paths as supported. |
| **Sensitive inputs** | Keep `customerInputs` in memory only; never log/audit/persist raw values; `bill_account_ref` remains null unless product approves masked storage. Idempotency stores only hash and final response body. |
| **Service id migration/backfill** | Add nullable `service_id` with no backfill; new rows set it. If FK is added, verify catalog admin tests and deletion policy. Payment lookup may still show null history until a later lookup change. |
| **Unique payment reference collision** | Use cryptographic UUID/date-based reference and unique DB index; a collision rolls back and is not part of happy path. Do not retry inside the transaction blindly. |
| **Mock timing/flakiness** | Use `after` behavior pause near 5s (under 10s adapter timeout), poll mock DB for accepted payment row, assert HTTP still pending; avoid `request_log` until after finish; close mock/app/DB cleanly. |
| **Audit failure rolls back financial transaction** | Intentional under ADR 0006/0013: an audit write failure inside hold/capture/outcome should fail the transaction rather than leave un-audited money movement. #55's non-blocking inquiry audit is different. |
| **OpenAPI drift** | Update the planned OpenAPI request/response and add an ADR for the fresh-quote contract and transaction split; do not leave `inquiryId` required-only documentation in place. |

### Decisions (approved before implementation)

1. **Payment request contract: resolved.** `billerCode`, `serviceCode`, and `customerInputs` are required; optional `inquiryId` is accepted as correlation metadata only. The idempotency request hash covers only the semantic fields (`billerCode`, `serviceCode`, canonicalized `customerInputs`), so including or omitting `inquiryId` does not change the payment intent.
2. **Role scope: resolved.** Customer-only for #56. Agent-on-behalf payments and commission payout stay out of scope.
3. **Response shape: resolved.** The customer response omits `commission` and returns `billerReference` immediately on the synchronous success path. `docs/roadmap/openapi.planned.yaml` matches this contract.
4. **`service_id` FK: resolved.** Add nullable `payments.payment.service_id` with a cross-schema FK to `catalog.biller_services(id)` in the reviewed migration; existing rows stay `NULL` with no backfill.
5. **`billAccountRef`: resolved.** Keep `billAccountRef` null; raw customer inputs are never persisted.
6. **Endpoint rollout: resolved.** Merge the customer success slice with an explicit guard that refuses to mark any non-`PAID` biller result as `COMPLETED`; refusal, timeout, retry, callback, reconciliation, and refund flows remain for their dedicated issues. No hidden feature flag.

---

## 12. Implementation order (TDD)

1. Add this plan and get approval for the contract/open decisions.
2. Add the failing real-PostgreSQL happy-path e2e test with production wiring, mock ElectroCo server, deterministic pause, observer connection, and final assertions.
3. Add the strict request schema, controller, `PaymentOrchestrationModule` wiring, and `AppModule` registration; run the test red at the first missing orchestration dependency.
4. Add focused failing tests for outer-transaction `holdFunds`; implement port/service/repository support and pass them without changing standalone hold behavior.
5. Add nullable `service_id` schema/migration and `Payment`/repository mapping; pass payment persistence tests.
6. Add `PAYMENT_CREATION_TRANSACTION_PORT` and Drizzle transaction implementation with atomic rollback/commit coverage.
7. Implement `CreatePaymentService` preflight, creation/hold/dispatch transaction, post-commit adapter `pay`, outcome handler call, and response mapping; make the main e2e pass.
8. Add idempotency replay assertion and non-`PAID` guard unit coverage.
9. Update OpenAPI/ADR and documentation surfaces; run formatting, lint, type-check, architecture tests, focused Postgres e2e, and relevant regression tests.
10. Review diff for no provider-specific code outside `biller-integration`, no raw customer inputs in logs/audit/storage, no floating-point money, and no second outcome/settlement path.

---

## 13. Acceptance checklist

- [ ] `POST /v1/payments` accepts the approved fresh-quote request contract and requires auth + `Idempotency-Key`.
- [ ] Active catalog service and inputs are validated server-side; fresh biller inquiry amount is used; catalog min/max enforced with exact money.
- [ ] Customer payment stores `commission = 0.00`; fee calculation uses `FeeCalculationService`; total is bill + fee.
- [ ] A payment row is created through the aggregate/repository and reaches `FUNDS_HELD` then `SENT_TO_BILLER` before the biller `pay` call.
- [ ] Hold, hold ledger entries, hold audit, payment row/history commit atomically in Transaction A; rollback prevents any biller call.
- [ ] No DB transaction or payment/wallet/hold lock is held while the ElectroCo adapter is invoked.
- [ ] Real ElectroCo mock receives exactly one successful `pay` request with reference, bill amount, and customer input; no customer input leaks to logs/audit.
- [ ] `PAID` is handled only through `BillerOutcomeHandler`, producing `COMPLETED` v3, captured hold, capture ledger entries, audits, and `payment.completed` outbox in one transaction.
- [ ] Ledger sums are zero; customer available/held/total and biller clearing/platform balances match the expected table; no agent commission entry.
- [ ] Independent PostgreSQL connection sees committed hold/ledger/payment/audit while the real mock call is paused, and `FOR UPDATE NOWAIT` probes prove locks released.
- [ ] Duplicate same-key/same-body request returns original response with no new payment, hold, ledger, outbox, inquiry, or biller call.
- [ ] Non-`PAID` results cannot be marked `COMPLETED`; failure/timeout/refund/callback/requery/agent work remains out of scope.
- [ ] Real-PostgreSQL integration test and focused wallet/payment regression tests pass; architecture/type/lint checks pass after implementation.
- [ ] OpenAPI/ADR updates document the approved contract and transaction boundary.

---

## 14. Sequence diagram

```mermaid
sequenceDiagram
    autonumber
    participant C as Customer
    participant API as POST /v1/payments
    participant ID as IdempotencyService
    participant CAT as Catalog
    participant ADP as BillerAdapter (ElectroCo)
    participant MOCK as ElectroCo mock/API
    participant TXA as Transaction A<br/>payment + hold + state
    participant W as Wallets/Hold + Ledger
    participant PG as PostgreSQL
    participant OUT as BillerOutcomeHandler<br/>Transaction B
    participant OB as Outbox

    C->>API: POST /v1/payments + Idempotency-Key<br/>{billerCode, serviceCode, customerInputs, optional inquiryId}
    API->>ID: run(userId, key, semantic hash)
    alt completed duplicate
        ID-->>API: stored response
        API-->>C: original 200 result
    else first request
        ID->>CAT: validateInputsByCode
        CAT-->>ID: active service metadata + min/max
        ID->>ADP: inquire(inputs)
        ADP->>MOCK: GET/POST inquiry (no payment/hold tx)
        MOCK-->>ADP: bill amount / billRef
        ADP-->>ID: canonical FOUND quote
        ID->>ID: enforce min/max, calculate fee, commission=0, total
        ID->>TXA: run creation transaction
        TXA->>PG: INSERT payment INITIATED v0
        TXA->>W: holdFunds(total, paymentId, {transaction})
        W->>PG: lock wallet, check available, insert ACTIVE hold + hold ledger + audit
        TXA->>PG: apply FRAUD_CHECKS_PASSED -> FUNDS_HELD v1, history 1
        TXA->>PG: apply REQUEST_SENT -> SENT_TO_BILLER v2, history 2
        TXA->>PG: COMMIT
        TXA-->>ID: committed snapshot (no tx open)
        Note over ID,MOCK: No DB transaction or wallet/payment lock is open here.
        ID->>ADP: pay(reference, inputs, billAmount)
        ADP->>MOCK: POST ElectroCo payment
        MOCK->>MOCK: record PAID, then pause (after-delay behavior)
        Note over API,PG: Integration test observes from an independent connection:<br/>payment SENT_TO_BILLER v2, ACTIVE hold, hold ledger, audit visible;<br/>FOR UPDATE NOWAIT on payment/wallet/hold succeeds.
        MOCK-->>ADP: PAID + billerReference
        ADP-->>ID: canonical PAID
        ID->>OUT: applyBillerOutcome(COMPLETED, source SYNC, billerReference)
        OUT->>PG: lock payment; COMPLETED v3, history 3
        OUT->>W: captureHold(paymentId, {transaction})
        W->>PG: CAPTURED hold + capture ledger entries + audit
        OUT->>PG: payment.outcome.applied audit
        OUT->>OB: enqueue payment.completed (same tx)
        OUT->>PG: COMMIT Transaction B
        OUT-->>ID: APPLIED / COMPLETED
        ID-->>API: 200 completed payment
        API->>ID: complete stored response
        ID-->>C: 200 completed payment
    end
```
