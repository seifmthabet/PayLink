# Issue #61 — Refusal path: `FAILED` → `REFUNDED` with a clear reason: implementation plan

- **Status:** Implemented on branch `feat/payment-refusal-61` (approved 2026-12-17; pending review and merge).
- **Approved decisions:** (1) atomic `FAILED` + `REFUNDED` in one transaction; (2) HTTP 422 confirmed refusal uses the OpenAPI `PaymentError` shape with top-level `code` from `PaymentFailureCode`; (3) `ACCOUNT_SUSPENDED`, validated raw biller reason code, and `failure_code`/`biller_failure_code` columns approved; (4) `BILL_ALREADY_PAID`/`BILLER_UNAVAILABLE` map to `BILLER_REFUSED`; (5) `failureCode` added to `PaymentDetail` and the web/API OpenAPI specs aligned.
- **Repository baseline:** `main` at `e7f4d19` (includes #56 happy path, #57 timeout/re-query, #58 agent payments, #176 merge). Working tree contains only documentation changes (`.vscode` files and `docs/api-gap-report.md` were already modified before this task).
- **Scope:** One customer-initiated payment to AquaCo through the normal orchestration flow. The hold commits, AquaCo explicitly refuses, the payment moves `SENT_TO_BILLER` → `FAILED` → `REFUNDED`, the held funds are released exactly once, and a safe customer-facing reason is returned and persisted. Verified by a real-PostgreSQL integration test using the real AquaCo mock (`apps/mock-billers`).
- **Evidence labels:**
  - **[Verified]** observed directly in the repository at this baseline.
  - **[Proposed]** design choice for #61, not yet implemented.
  - **[Assumption]** needs product/architecture confirmation before code.
  - **[Gap]** current behavior does not satisfy an issue requirement.

---

## 1. Issue understanding

### Acceptance criteria translated into verifiable outcomes

| # | Issue requirement | Verifiable outcome |
|---|---|---|
| 1 | Payment initiated through normal flow | `POST /v1/payments` with `billerCode: "AQUACO"`, `serviceCode`, `customerInputs: { accountNumber }`, valid `Idempotency-Key`. |
| 2 | Hold commits before biller call | After request starts, before `pay` returns: `wallet.holds` row is `ACTIVE`, `hold:<paymentId>` ledger pair exists, wallet `available` decreased and `held` increased by `amount + fee`. |
| 3 | PayLink calls external biller adapter | AquaCo mock request log has one `PayBillRequest` with the payment reference and bill amount. |
| 4 | AquaCo explicitly refuses with a reason code | Mock returns `PayBillResponse` with non-zero `ResultCode` (for example `AQ-106`) and HTTP 200. |
| 5 | Confirmed refusal classified as `FAILED` | `BillerOutcomeHandler` applies `SENT_TO_BILLER --BILLER_REFUSED--> FAILED`; payment history contains a `FAILED` row. |
| 6 | Outcome handler releases held funds exactly once | `WalletHoldService.releaseHold` runs inside the same DB transaction; hold becomes `RELEASED`; one `release:<paymentId>` ledger transaction exists with `HOLD_RELEASE` entries. |
| 7 | Payment reaches `REFUNDED` after release recorded | Payment row ends `REFUNDED` (version 4); history has `FAILED` (v3) then `REFUNDED` (v4); release is in the same commit, so no committed state says `REFUNDED` without released funds. |
| 8 | Reason mapped to safe customer message | API returns and payment detail exposes a stable failure code and a safe message from a fixed mapping, never raw biller XML/message or internals. |
| 9 | API response and persisted payment communicate reason | Creation refusal response identifies the payment/reference, status `REFUNDED`/refusal, failure code and message; `GET /v1/payments/{reference}` returns the same persisted code/message. |
| 10 | Repeat processing causes no duplicate side effect | Replaying the same `Idempotency-Key`, re-invoking the same refusal, or a concurrent duplicate refusal yields one hold release, one release ledger transaction, one audit row, and one `payment.failed` outbox row. |

### Strictly out of scope

- Approval/chargeback/dispute flows and manual refund endpoints.
- New billers or changes to ElectroCo, TopUpNet, or NetCo behavior except shared refusal mapping where required for regression safety.
- Reconciliation, callback retry, or requery scheduling changes (except routing refusal text through the same mapping).
- Notification delivery, SMS content generation, or new queue consumers.
- Reworking the global error envelope or authentication.

---

## 2. Repository investigation

### Verified modules, files, classes, ports, adapters, tests

| Area | Actual file / symbol | Verified behavior |
|---|---|---|
| Payment aggregate | `apps/api/src/modules/payments/domain/payment.ts` (`Payment`) | State only changes through `apply(trigger, options)`. Records `failureReason`, `billerReference`, history entry (`version`, `actorId`, `metadata`, `note`). `COMPLETED` clears `failureReason`. |
| Status list | `apps/api/src/modules/payments/domain/payment-status.ts` | `INITIATED`, `FUNDS_HELD`, `SENT_TO_BILLER`, `COMPLETED`, `REJECTED`, `FAILED`, `UNKNOWN`, `REFUNDED`. Final: `COMPLETED`, `REJECTED`, `REFUNDED`. |
| Transition table | `apps/api/src/modules/payments/domain/payment-transition-table.ts` | `SENT_TO_BILLER --BILLER_REFUSED--> FAILED`; `UNKNOWN --BILLER_LATER_REFUSED_OR_NOT_FOUND--> FAILED`; `FAILED --HOLD_RELEASED--> REFUNDED`; no transition out of any final state. `UNKNOWN` has no direct release transition. |
| Triggers | `apps/api/src/modules/payments/domain/payment-trigger.ts` | Contains `BILLER_REFUSED`, `BILLER_LATER_REFUSED_OR_NOT_FOUND`, `HOLD_RELEASED`, `BILLER_TIMEOUT`, etc. |
| Payment history | `apps/api/src/modules/payments/domain/payment-history-entry.ts`; `apps/api/src/modules/payments/infrastructure/payment.schema.ts` (`paymentHistory`) | Append-only rows keyed by `(payment_id, payment_version)`; `note`, allowlisted `metadata`, `actor_id`, `occurred_at`. |
| Payment persistence | `apps/api/src/modules/payments/infrastructure/drizzle-payment.repository.ts` (`DrizzlePaymentRepository`) | `findByIdForUpdate` uses `SELECT ... FOR UPDATE`. `save` updates only when `version` and `status` match the locked snapshot, then inserts history with `onConflictDoNothing`. Persists `failure_reason` but no failure code column. |
| Outcome handler | `apps/api/src/modules/payments/application/biller-outcome.handler.ts` (`BillerOutcomeHandler`) implements `PaymentOutcomePort` and `BillerTimeoutRecorder` | Single convergence path for SYNC/CALLBACK/REQUERY/RECONCILIATION outcomes. On `FAILED`: applies `BILLER_REFUSED` (or later-refused trigger) **and** `HOLD_RELEASED` in the same transaction, saves once with `expected.version/status`, calls `releaseHold`/`captureHold`, enqueues outbox, records audit, then commits. |
| Outcome port | `apps/api/src/modules/payments/application/biller-outcome.port.ts` | `PaymentOutcomeTransactionPort`, `PaymentOutcomeRepository`, `BillerOutcomeSettlement` (`captureHold`, `releaseHold`), `PaymentTimeoutInput/Result`. |
| Outcome transaction | `apps/api/src/modules/payments/infrastructure/drizzle-payment-outcome.transaction.ts` | One Drizzle transaction binds payment repo, callback-event claim, audit factory, outbox writer. |
| Contracts | `packages/contracts/src/types.ts` | `PaymentOutcome` has `paymentId`, `reference`, `status` (`COMPLETED`/`FAILED`/`UNKNOWN`), optional `reason`, `source`, `actorId`, `metadata`; no failure code or raw biller code. `PaymentFailed` event payload has optional `reason` and `billerReference`. |
| Payment creation workflow | `apps/api/src/modules/payment-orchestration/application/payment-workflow.ts` (`ExecutePaymentWorkflow`) | Validates catalog inputs, re-inquires biller, calculates fee, creates payment + hold + history v1/v2 + pending idempotency response in one transaction, commits, then calls `adapter.pay`. Handles `TIMEOUT` via `recordTimeout`, `REFUSED` only when `strategy.refusalStrategy === 'apply_failed'`, otherwise throws. |
| Customer orchestrator | `apps/api/src/modules/payment-orchestration/application/create-payment.service.ts` (`CreatePaymentService`) | Uses shared workflow with **`refusalStrategy: 'unsupported'`** [Gap for #61]. |
| Agent orchestrator | `apps/api/src/modules/payment-orchestration/application/create-agent-payment.service.ts` (`CreateAgentPaymentService`) | Uses shared workflow with `refusalStrategy: 'apply_failed'`; existing refusal test in `create-agent-payment.service.spec.ts` and `apps/api/test/agent-payment.e2e-spec.ts`. |
| Timeout / re-query | `apps/api/src/modules/payments/application/biller-outcome.handler.ts` (`recordTimeout`); `apps/api/src/modules/payment-orchestration/application/payment-requery.service.ts` | Timeout moves `SENT_TO_BILLER -> UNKNOWN` with hold intact, no outbox event. Re-query applies `PAID -> COMPLETED` or `REFUSED -> FAILED` (which triggers release). |
| Callback path | `apps/api/src/modules/payments/application/apply-biller-callback.service.ts` | Builds `FAILED` outcome with `reason = failureReason ?? failureCode ?? 'Biller reported failure'`. |
| Wallet hold/release | `apps/api/src/modules/wallets/wallet-ledger/application/wallet-hold.service.ts`; `.../infrastructure/drizzle-wallet-ledger.repository.ts`; `.../domain/hold.ts` | `holdFunds`, `captureHold`, `releaseHold`. Hold row unique on `payment_id`. Release locks wallet row, locks hold row `FOR UPDATE`, checks `releaseTransition`, writes `release:<paymentId>` ledger transaction, updates hold `ACTIVE -> RELEASED` with status guard, records audit. Replay when hold is already `RELEASED` returns the hold without new ledger/audit rows. |
| Ledger | `apps/api/src/modules/wallets/infrastructure/wallet-ledger.schema.ts` (`ledgerTransactions`, `ledgerEntries`, `walletHolds`) | `ledger_transactions.reference` unique; entries have `entry_type` (`HOLD`, `HOLD_RELEASE`, `CHARGE`, `FEE_INCOME`, `COMMISSION`, `REFUND`, `ADJUSTMENT`) and `bucket` (`AVAILABLE`, `HELD`). Hold pair: `-amount AVAILABLE`, `+amount HELD`. Release pair: `+amount AVAILABLE`, `-amount HELD`, both `HOLD_RELEASE` linked to `hold_id`, `payment_id`. |
| Biller adapter contract | `apps/api/src/modules/biller-integration/application/biller-adapter.types.ts` | `BillerPaymentResult` `REFUSED` = `{ status, reasonCode: RefusalReason, message }`; `RefusalReason` = `INVALID_ACCOUNT`, `AMOUNT_NOT_ACCEPTED`, `BILL_ALREADY_PAID`, `BILLER_UNAVAILABLE`, `REJECTED_BY_BILLER`. No raw biller code. |
| AquaCo adapter | `apps/api/src/modules/biller-integration/infrastructure/aquaco/aquaco.adapter.ts` | SOAP/XML over `POST /ws` with `AbortSignal.timeout`. Maps `AQ-101/102/103` to canonical reasons; all other non-zero codes fall back to `REJECTED_BY_BILLER`; connection-not-sent `ECONNREFUSED` etc. is `REFUSED`/`BILLER_UNAVAILABLE`; timeout/5xx/malformed SOAP is `TIMEOUT`; non-2xx 4xx is `REFUSED`/`REJECTED_BY_BILLER`. `queryStatus` maps `AQ-110` to `NOT_FOUND`. |
| AquaCo mock (real) | `apps/mock-billers/src/billers/aquaco/router.ts`; `apps/mock-billers/src/billers/payment-service.ts`; `apps/mock-billers/src/seed.ts` | Real SOAP/XML mock on `mock.ports.aquaco`, controlled by `/__control/behaviors`. Seed bills: `WA-100245` (120.50 open), `WA-100246` (75.00 open), `WA-100247` (0.00, `PAID`), `WA-100250` (60.00, `SUSPENDED`). |
| Payment API query | `apps/api/src/modules/payments/api/payment-query.mapper.ts`; `.../payment-query.controller.ts`; `.../infrastructure/drizzle-payment-query.adapter.ts` | `GET /v1/payments/{reference}` returns owner-scoped `PaymentDetailResponse` with `status`, `failureReason`, history, internals. No `failureCode`. |
| Auth / roles | `apps/api/src/modules/payments/api/payment-query.controller.ts`; `.../payment-orchestration/api/payment-creation.controller.ts` | Customer role owns payment; agent route separate; support lookup separate. |
| Audit | `apps/api/src/modules/audit/` (`AuditPort`, `DrizzleAudit`) | `audit.audit_log` rows with `action`, `entity_type`, `entity_id`, `actor_id`, `actor_type`, `reason`, `correlation_id`, `details` jsonb, inside the caller's transaction. |
| Outbox | `apps/api/src/modules/outbox/` (`OutboxWriter`, `DrizzleOutboxStore`) | `messaging.outbox_messages`, unique `message_id`; written in the same transaction; relay publishes to RabbitMQ. `payment.failed:<paymentId>` and `payment.completed:<paymentId>` message ids. |
| Existing unit tests | `apps/api/src/modules/payments/application/biller-outcome.handler.spec.ts`; `.../payment-orchestration/application/create-payment.service.spec.ts`; `.../create-agent-payment.service.spec.ts`; `.../aquaco.adapter.spec.ts` | Cover outcomes, timeouts, idempotency, and current adapter codes. `create-payment.service.spec.ts` currently **expects** customer `REFUSED` to throw `PAYMENT_RESULT_UNSUPPORTED`; this expectation must be replaced by the #61 behavior. |
| Existing integration tests | `apps/api/test/payment-outcome.e2e-spec.ts`, `payment-happy-path.e2e-spec.ts`, `payment-timeout.e2e-spec.ts`, `wallet-capture-release.e2e-spec.ts`, `agent-payment.e2e-spec.ts`, `electroco-mock.e2e-spec.ts`; `apps/api/test/helpers/postgres-testcontainer.ts` | Real PostgreSQL 18 testcontainer with Drizzle migrations; real `apps/mock-billers` in-process; direct SQL verification of payment, holds, ledger, audit, outbox. |
| OpenAPI 1.1.0 contract | `apps/web/openapi/openapi.json` | `PaymentFailureCode` = `BILLER_REFUSED`, `BILLER_ACCOUNT_NOT_FOUND`, `BILLER_AMOUNT_REJECTED`, `BILLER_ACCOUNT_SUSPENDED`, `NOT_FOUND_AT_BILLER`. `Payment` has `failureReason` and `failureCode`; `PaymentDetail` has `failureReason` but **no** `failureCode`. `ErrorCode` does not include `PAYMENT_BILLER_REFUSED`. |
| Web mapping | `apps/web/src/api/errors.ts`; `apps/web/src/i18n/en.ts` | Web expects `PaymentFailureCode` and renders messages: `BILLER_REFUSED` → "The biller refused this payment."; `BILLER_ACCOUNT_NOT_FOUND` → "The biller could not find that customer account."; `BILLER_AMOUNT_REJECTED` → "The biller rejected the submitted amount."; `BILLER_ACCOUNT_SUSPENDED` → "That account is suspended at the biller."; `NOT_FOUND_AT_BILLER` → "No matching record was found at the biller." |

---

## 3. Current payment lifecycle

### Verified state machine (`payment-transition-table.ts`)

```text
INITIATED
  |-- FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE --> FUNDS_HELD
  |-- FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT --> REJECTED
FUNDS_HELD
  |-- REQUEST_SENT_TO_BILLER --> SENT_TO_BILLER
SENT_TO_BILLER
  |-- BILLER_CONFIRMED --> COMPLETED
  |-- BILLER_REFUSED --> FAILED
  |-- BILLER_TIMEOUT --> UNKNOWN
UNKNOWN
  |-- BILLER_LATER_CONFIRMED --> COMPLETED
  |-- BILLER_LATER_REFUSED_OR_NOT_FOUND --> FAILED
FAILED
  |-- HOLD_RELEASED --> REFUNDED
COMPLETED / REJECTED / REFUNDED  (final; no outgoing transitions)
```

### How confirmed refusal and refund are represented today

**[Verified]** `BillerOutcomeHandler.applyInTransaction` maps a non-final payment with outcome `FAILED` to the trigger (`BILLER_REFUSED` from `SENT_TO_BILLER`, or `BILLER_LATER_REFUSED_OR_NOT_FOUND` from `UNKNOWN`), then immediately applies `HOLD_RELEASED` in the same method. It then:

1. saves the payment with the expected `(version, status)` guard;
2. calls `settlement.releaseHold` with the same DB transaction;
3. enqueues `payment.failed` with id `payment-failed:<paymentId>`;
4. writes one `payment.outcome.applied` audit row with `currentStatus` `REFUNDED` and `appliedTransitions: 2`.

Because save, release, audit, and outbox are all inside `transactions.run`, a release failure rolls back the payment update too. The payment row therefore becomes `REFUNDED` only in the same commit where the hold becomes `RELEASED` and the release ledger transaction exists. Both history rows (`FAILED` version 3, `REFUNDED` version 4) are inserted in that same commit.

**[Verified] Durable `FAILED` rows are not produced by the normal path.** `BillerOutcomeHandler` treats a row that is already `FAILED` as a durable state and returns `REJECTED/ILLEGAL_TRANSITION`; its comment says recovery from durable `FAILED` is a separate compensation flow. This matches current tests (`payment-outcome.e2e-spec.ts`: "rejects a biller outcome on a durable FAILED row").

**[Verified] Customer refusal is not wired.** `CreatePaymentService` sets `refusalStrategy: 'unsupported'`. When AquaCo returns `REFUSED` on the customer route, `ExecutePaymentWorkflow` falls into `result.status !== 'PAID'` and throws `ExternalGatewayError('PAYMENT_RESULT_UNSUPPORTED')` (HTTP 502). The payment stays `SENT_TO_BILLER`, the hold stays `ACTIVE`, and no refund occurs. This is the main functional gap for #61.

**[Verified] Agent refusal already works** but returns the biller adapter's message directly and uses code `PAYMENT_BILLER_REFUSED` (not in OpenAPI 1.1.0 `ErrorCode`), with no failure code persisted.

### Lifecycle conclusion for #61

- The existing `FAILED -> REFUNDED` semantics match the issue exactly: `FAILED` is the confirmed biller refusal transition, `REFUNDED` is the successful release of the original hold.
- The issue's sequence "payment reaches `FAILED`, then release commits, then `REFUNDED`" maps to two history entries inside one transaction; there is no externally visible `FAILED` state. This is acceptable and preferable for atomicity, but it must be stated in the implementation and tests. If product explicitly requires a committed `FAILED` row before release, that would be a larger change (separate compensation flow and durable-`FAILED` recovery) and is **not** recommended. **[Assumption]** Confirm that atomic `FAILED`+`REFUNDED` history in one transaction satisfies "FAILED → REFUNDED".

---

## 4. Refusal classification

### Verified classification table (AquaCoAdapter.pay)

| Biller response | Adapter result | Classification | Hold effect |
|---|---|---|---|
| HTTP 200, `PayBillResponse`, `ResultCode` `0`, non-empty `AquaReceipt` | `PAID` | Confirmed success | Capture on `COMPLETED` |
| HTTP 200, `PayBillResponse`, non-zero `ResultCode` (any code) | `REFUSED` with mapped canonical reason or `REJECTED_BY_BILLER` fallback | **Confirmed refusal** | Release once via `FAILED -> REFUNDED` |
| HTTP 4xx (excluding 200/3xx) | `REFUSED` with `REJECTED_BY_BILLER` | Confirmed refusal (biller answered) | Release once |
| HTTP 5xx, 3xx, malformed/XXE XML, missing `AquaReceipt` on code `0` | `TIMEOUT` | Uncertain | Keep hold; `UNKNOWN` |
| Fetch timeout / `AbortSignal` / unknown transport error | `TIMEOUT` | Uncertain | Keep hold; `UNKNOWN` |
| Connection refused/DNS failure before sending (`ECONNREFUSED`, `ENOTFOUND`, `EAI_AGAIN`, `EHOSTUNREACH`, `ENETUNREACH`) | `REFUSED` with `BILLER_UNAVAILABLE` | Confirmed not sent (safe to release) | Release once |
| Local input validation (missing account, non-EGP, >2 decimals) | Throws `DomainValidationError` before HTTP | Application error; no biller call | No hold/refuse before hold in practice |

Verified in `aquaco.adapter.ts` and shared contract tests in `apps/api/test/contracts/biller-adapter.contract.ts` (which also assert every adapter returns `TIMEOUT` for no-answer and `REFUSED`/`BILLER_UNAVAILABLE` for unreachable).

### Gaps found for #61

1. **[Gap] Customer route does not use refusal handling.** `CreatePaymentService` must treat `REFUSED` like the agent route and apply `FAILED`.
2. **[Gap] AquaCo code coverage is incomplete.** `AQ-106` (suspended account, returned for seeded `WA-100250`) falls back to `REJECTED_BY_BILLER`; `AQ-104`, `AQ-105`, `AQ-199` also collapse to the same fallback. There is no canonical `ACCOUNT_SUSPENDED` reason.
3. **[Gap] Raw biller reason code is discarded.** `BillerPaymentResult` has no field for the raw `ResultCode`; only the canonical reason and adapter-authored English message survive. The issue asks to retain the biller-specific code under project conventions and to preserve diagnostic info for unknown codes.
4. **[Gap] Mapping to customer-facing messages is mixed into the adapter.** `AquaCoAdapter.REFUSAL_MESSAGES` is adapter-owned text and is currently returned directly in the 422 response and stored in `failure_reason`. There is no shared application mapping to OpenAPI `PaymentFailureCode` or to the web i18n messages.
5. **[Gap] Callback and re-query paths pass raw text into `outcome.reason`.** `ApplyBillerCallbackService` passes `failureReason`/`failureCode`; `PaymentRequeryService` passes `result.message`. They need the same normalization so every source produces a safe code/message.

### Proposed classification contract improvements (smallest justified)

- **[Proposed]** Add `ACCOUNT_SUSPENDED` to `REFUSAL_REASONS` (`biller-adapter.types.ts`) and map AquaCo `AQ-106` to it.
- **[Proposed]** Add optional `billerReasonCode?: string` to the `REFUSED` member of `BillerPaymentResult`, set by AquaCo to the raw `ResultCode` after validating it matches a safe pattern (for example `/^[A-Z0-9_-]{1,32}$/`). Do not pass raw `ResultMessage` or XML. Update the shared contract allowlist (`ALLOWED_KEYS.REFUSED`) to include `billerReasonCode`.
- **[Proposed]** Add a payments-domain mapping module (for example `apps/api/src/modules/payments/domain/payment-failure-reason.ts`) that maps canonical `RefusalReason` (and later callback/requery sources) to:
  - `failureCode`: one of the OpenAPI 1.1.0 `PaymentFailureCode` values;
  - `customerMessage`: fixed safe text matching `apps/web/src/i18n/en.ts`.
- **[Proposed]** Treat unknown/unmapped raw codes as `REJECTED_BY_BILLER` → `BILLER_REFUSED` → safe fallback message, while retaining the validated raw code for audit/support diagnostics.
- Keep timeouts and ambiguous transport failures as `TIMEOUT`/`UNKNOWN`; never release on an exception or on malformed biller output.

---

## 5. Proposed execution sequence

1. Client calls `POST /v1/payments` with AquaCo input and `Idempotency-Key`.
2. `CreatePaymentService` runs fraud eligibility and calls `ExecutePaymentWorkflow` with refusal handling enabled.
3. Workflow validates catalog inputs, re-inquires AquaCo (`GetBillRequest`), computes fee, creates `Payment` (`INITIATED`), and inside one DB transaction:
   - inserts payment row;
   - calls `holdFunds` (wallet row lock, balance check, hold row + ledger pair, audit);
   - transitions `INITIATED -> FUNDS_HELD -> SENT_TO_BILLER` with history v1/v2;
   - stores the pending 202 response in the idempotency table.
4. Transaction commits. The hold is now durable before any biller `pay` call.
5. Workflow calls `AquaCoAdapter.pay` outside any transaction.
6. AquaCo mock returns `PayBillResponse` with non-zero `ResultCode` (for example `AQ-106`).
7. Adapter validates the response, maps to canonical reason + raw code, returns `REFUSED` (not `TIMEOUT`).
8. Workflow maps the refusal to internal `failureCode` and customer message, then calls `BillerOutcomeHandler.applyBillerOutcome` with `status: 'FAILED'`, `source: 'SYNC'`, canonical code, raw code, and safe reason.
9. Handler opens the outcome transaction:
   - locks payment `FOR UPDATE`;
   - rejects final/illegal states;
   - applies `BILLER_REFUSED` to `FAILED` and `HOLD_RELEASED` to `REFUNDED` on the aggregate;
   - saves payment with version/status guard and writes both history rows;
   - calls `releaseHold` in the same transaction (wallet lock, hold lock, status `ACTIVE -> RELEASED`, `release:<paymentId>` ledger pair, release audit);
   - enqueues `payment.failed` with safe reason and failure code;
   - records `payment.outcome.applied` audit with code/reason details;
   - commits all or rolls back all.
10. Workflow returns the refusal HTTP response (see section 8). On success the payment is `REFUNDED` and the funds are available again.

---

## 6. Refund/release design

### Verified existing guarantees (reuse, do not duplicate)

- **One lock order in the outcome transaction:** payment row `FOR UPDATE` first (`DrizzlePaymentRepository.findByIdForUpdate`), then wallet rows ordered by id (`lockWallets`), then hold row `FOR UPDATE`. This matches existing capture/release tests.
- **Optimistic guard on payment:** `save(payment, { version, status })` filters on both; failure returns `VERSION_CONFLICT` and no settlement runs.
- **Hold idempotency:**
  - `wallet.holds.payment_id` is unique, so a payment has at most one hold.
  - `releaseTransition('RELEASED')` returns `REPLAY`; `releaseTransition('CAPTURED')` throws `HOLD_ALREADY_CAPTURED`.
  - `releaseHoldInTransaction` re-reads and locks the hold and checks status again after acquiring the lock.
  - `ledger_transactions.reference` is unique on `release:<paymentId>`; a duplicate insert fails the transaction.
  - The hold update uses `WHERE id = ? AND status = 'ACTIVE'`; losing the race throws `HOLD_NOT_ACTIVE`.
- **Original paying account:** `releaseHold` reads `hold.walletId` and `hold.amount` from the stored hold, not from caller-supplied amounts. It therefore always reverses the exact wallet and amount used by `holdFunds`, including agent-wallet payments.
- **Atomicity of state + money:** payment save, hold release, release ledger entries, release audit, outcome audit, and `payment.failed` outbox row all share the `PaymentOutcomeTransactionPort` transaction. A failure in any step rolls back all of them; there is no window where payment is `REFUNDED` without released funds or funds are released without `REFUNDED`.
- **Ledger effect (verified):** hold created `AVAILABLE -total`, `HELD +total` with `entry_type=HOLD`. Release creates `AVAILABLE +total`, `HELD -total` with `entry_type=HOLD_RELEASE` under reference `release:<paymentId>`, linked by `hold_id` and `payment_id`. There is no `REFUND` entry type used here and no capture entry on the refusal path.

### Proposed changes

- **[Proposed]** Keep `BillerOutcomeHandler` as the only writer of release for biller outcomes. Do not add release calls to controllers, adapters, or the workflow. The workflow only passes the mapped refusal into `applyBillerOutcome`.
- **[Proposed]** Persist failure metadata on the payment (section 7) inside the same outcome transaction, so code/message commit with `REFUNDED`.
- **[Proposed]** Keep the existing "durable `FAILED` is not auto-recovered" rule. Because normal refusal never commits `FAILED` alone, a transient release failure leaves the payment in `SENT_TO_BILLER` or `UNKNOWN` with the hold `ACTIVE`; the caller receives an error, and retry/re-query can process the refusal again safely.
- **[Proposed]** Ensure the workflow verifies the outcome result after `applyBillerOutcome`: `disposition` `APPLIED` or `IGNORED` (duplicate/concurrent) is accepted; on `APPLIED`, require `currentStatus === 'REFUNDED'`. On `REJECTED`/error, do not tell the customer the payment was refunded; throw a domain/HTTP error consistent with the existing 5xx path (see section 8).
- **[Proposed]** No new wallet release method or ledger type is needed. `releaseHold` already satisfies exactly-once release and invariant preservation.

### Duplicate/concurrency outcomes (verified handler behavior)

| Scenario | Expected result | Basis |
|---|---|---|
| Same refusal processed twice sequentially | First `APPLIED` → `REFUNDED`, second sees final `REFUNDED` with `FAILED` outcome → `IGNORED/DUPLICATE`; no release, no audit, no outbox. | `isFinalStatus`/`isDuplicateFinal` in handler; existing tests. |
| Concurrent duplicate refusals | Payment row `FOR UPDATE` serializes; one `APPLIED`, the other `IGNORED/DUPLICATE`; release reference unique as backup. | Existing concurrent tests for capture/callback. |
| Refusal after already `REFUNDED` | `IGNORED/DUPLICATE`; balances unchanged. | Handler final-state guard. |
| Refusal after `COMPLETED` | `IGNORED/FINAL_STATE`; balances unchanged. | Handler final-state guard. |
| Stale refusal trying to overwrite newer outcome | Rejected/ignored by status/version guard and final-state guard. | Handler + repository. |
| Refusal after `UNKNOWN` | Allowed: `BILLER_LATER_REFUSED_OR_NOT_FOUND` → `FAILED` → `REFUNDED`. | Transition table + handler. |
| Release transaction fails (hold missing, audit failure, DB error) | Whole transaction rolls back; payment stays `SENT_TO_BILLER`/`UNKNOWN`, hold stays `ACTIVE`, no ledger/outbox/outcome audit; caller gets error. Retry can succeed. | Verified by existing audit-failure test pattern. |
| Idempotent replay of the creation request after refusal | `IdempotencyService` returns stored 422 response; no second payment, hold, biller call, ledger row, audit, or outbox row. | Idempotency service + agent refusal test. |

---

## 7. Reason-code mapping

### Actual AquaCo mock reason codes [Verified]

From `apps/mock-billers/src/billers/aquaco/router.ts` and `payment-service.ts`:

| Condition | Raw `PayBillResponse.ResultCode` | HTTP behavior |
|---|---|---|
| Account not found on pay | `AQ-101` | HTTP 200 SOAP response |
| Amount greater than outstanding bill | `AQ-102` | HTTP 200 SOAP response (requires bill change between inquiry and pay; inquiry amount caps normal flow) |
| Bill already paid or zero outstanding | `AQ-103` | HTTP 200 SOAP response; seeded `WA-100247` is `PAID` with 0.00, but adapter inquiry rejects zero amounts as `UNAVAILABLE`, so this code is reachable through lookup/pay edge cases and status queries |
| Reference reused with different details | `AQ-104` | HTTP 200 SOAP response |
| Invalid request (bad amount syntax, missing reference/account) | `AQ-105` | HTTP 200 SOAP response; malformed/missing content-type returns HTTP 500 SOAP fault |
| Account suspended | `AQ-106` | HTTP 200 SOAP response; seeded `WA-100250` triggers it naturally |
| Control-forced failure (`fail_with`) | caller-supplied code (for example `AQ-106`, `AQ-199`, or a test string) | HTTP 200 SOAP response with that `ResultCode` |
| Default refused payment with no stored error code | `AQ-199` | HTTP 200 SOAP response |
| Payment reference not found on status query | `AQ-110` | HTTP 200 SOAP response on `GetPaymentStatusRequest` |
| Simulated infrastructure fault (`httpStatus`/SOAP fault) | `AQ-201` | Non-XML JSON or HTTP 5xx SOAP fault → adapter returns `TIMEOUT` |

`/__control/behaviors` with `biller: "AQUACO", operation: "pay", fail_with: "..."` causes the mock to store that code and return it in `PayBillResponse`. For the main #61 scenario, the seeded suspended bill `WA-100250` (or `fail_with: "AQ-106"` on `WA-100245`) gives a natural explicit refusal with no special timing.

### Proposed mapping table

| AquaCo raw code | Current adapter result | Proposed canonical `RefusalReason` | Proposed `PaymentFailureCode` (OpenAPI) | Customer-facing message | Refund behavior |
|---|---|---|---|---|---|
| `AQ-101` | `REFUSED` / `INVALID_ACCOUNT` | `INVALID_ACCOUNT` | `BILLER_ACCOUNT_NOT_FOUND` | "The biller could not find that customer account." | Release hold once |
| `AQ-102` | `REFUSED` / `AMOUNT_NOT_ACCEPTED` | `AMOUNT_NOT_ACCEPTED` | `BILLER_AMOUNT_REJECTED` | "The biller rejected the submitted amount." | Release hold once |
| `AQ-103` | `REFUSED` / `BILL_ALREADY_PAID` | `BILL_ALREADY_PAID` | `BILLER_REFUSED` (no dedicated OpenAPI code) | "The biller refused this payment." | Release hold once |
| `AQ-104` | `REFUSED` / `REJECTED_BY_BILLER` | `REJECTED_BY_BILLER` | `BILLER_REFUSED` | "The biller refused this payment." | Release hold once |
| `AQ-105` (HTTP 200 response) | `REFUSED` / `REJECTED_BY_BILLER` | `REJECTED_BY_BILLER` | `BILLER_REFUSED` | "The biller refused this payment." | Release hold once |
| `AQ-105` (HTTP 500 SOAP fault) | `TIMEOUT` | n/a | n/a (`UNKNOWN`) | Pending message from existing timeout response | Keep hold |
| `AQ-106` | `REFUSED` / `REJECTED_BY_BILLER` today | **New:** `ACCOUNT_SUSPENDED` | `BILLER_ACCOUNT_SUSPENDED` | "That account is suspended at the biller." | Release hold once |
| `AQ-110` (status query) | `NOT_FOUND` | n/a (not a refusal during requery) | `NOT_FOUND_AT_BILLER` if reconciliation later fails it | "No matching record was found at the biller." (reconciliation path) | Keep hold until resolved; release only when failed |
| `AQ-199` | `REFUSED` / `REJECTED_BY_BILLER` | `REJECTED_BY_BILLER` | `BILLER_REFUSED` | "The biller refused this payment." | Release hold once |
| `AQ-201` / non-XML / 5xx | `TIMEOUT` | n/a | n/a (`UNKNOWN`) | Pending message | Keep hold |
| Unknown/unmapped non-zero code | `REFUSED` / `REJECTED_BY_BILLER` | `REJECTED_BY_BILLER` (fallback) | `BILLER_REFUSED` | "The biller refused this payment." | Release hold once; raw code kept for support |
| Connection refused before send | `REFUSED` / `BILLER_UNAVAILABLE` | `BILLER_UNAVAILABLE` | `BILLER_REFUSED` | "The biller refused this payment." (or "The biller could not be reached"; see open question) | Release hold once |

### Persistence [Proposed]

- Add nullable `failure_code` (`varchar`/`text`) on `payments.payment` and nullable `biller_failure_code` (bounded length) for the validated raw code. Keep existing `failure_reason` as the safe customer message, or store a stable message key and derive the message. **[Proposed]** Store the customer-facing message in `failure_reason` because `PaymentDetail` already exposes `failureReason` and existing web code can show it; store the stable identifier in `failure_code`.
- Extend `Payment` aggregate/snapshot/schema/repository to persist and rehydrate `failureCode` and `billerFailureCode`. Clear `failureCode`/`billerFailureCode` on `COMPLETED` like `failureReason`.
- Failure timestamp is already available from `payments.payment_history` (`occurred_at` of the `FAILED` row) and `payment.updated_at`; no extra timestamp column is required unless reporting needs it. **[Proposed]** Reuse history timestamp.
- Do not persist raw biller XML, raw `ResultMessage`, stack traces, HTTP details, or credentials. The raw validated code may be stored in `biller_failure_code` and/or audit `details.billerReasonCode`; customer responses only expose `failureReason` and `failureCode`.
- Extend `PaymentOutcome` in `packages/contracts` with optional additive fields `failureCode?: PaymentFailureCode` and `billerReasonCode?: string`. Existing producers remain valid.
- Extend `packages/contracts` / shared types for `PaymentFailureCode` so both API and web share the same five values from OpenAPI 1.1.0.

### Retrieval by the customer

- Creation refusal response (section 8) carries the failure code/message and payment reference.
- `GET /v1/payments/{reference}` (`PaymentQueryController` → `PaymentDetailResponse`) should expose `failureCode: string | null` alongside `failureReason`, `status`, and `history`. History entries also carry the safe reason in `note` and code in allowlisted `metadata` (`failureCode`, `source`).
- Update `PaymentDetailResponse` mapper and OpenAPI/web generated types if `failureCode` is added to `PaymentDetail`. **[Gap]** The supplied 1.1.0 spec includes `failureCode` on `Payment` but not `PaymentDetail`; either add it to the API response as an additive field and align the spec, or rely on `Payment` shape for creation response and keep detail unchanged. Recommended: add `failureCode` to `PaymentDetail` as a small additive contract fix.

---

## 8. API response design

### Current verified behavior

- Successful payment: HTTP 200 with `{ id, reference, billerCode, serviceCode, amount, fee, total, currency, status: "COMPLETED", billerReference }` (customer) or plus `commission` (agent).
- Timeout: HTTP 202 with `{ ..., status: "UNKNOWN", billerReference: null }`.
- Agent refusal today: HTTP 422 with custom body `{ statusCode: 422, code: "PAYMENT_BILLER_REFUSED", message: <adapter message>, timestamp, path }`. This is returned directly by the workflow, bypassing `GlobalExceptionFilter`. Customer refusal today is not this; it throws 502 `PAYMENT_RESULT_UNSUPPORTED`.
- Global error envelope is `{ statusCode, code, message, timestamp, path }` (API 1.0.0 style), while OpenAPI 1.1.0 plans `{ code, message, details, timestamp, requestId }` with 422 `PaymentError` containing `payment`. That broader envelope migration is documented in `docs/api-gap-report.md`.

### Proposed response for a confirmed refusal [Proposed]

Keep the existing 422 convention already used and tested for agent payments, but replace the raw biller message with the mapped safe message and include the persisted payment fields so the caller can show the reason and status:

```json
{
  "statusCode": 422,
  "code": "BILLER_REFUSED",
  "message": "That account is suspended at the biller.",
  "timestamp": "2026-12-17T12:00:00.000Z",
  "path": "/v1/payments",
  "payment": {
    "id": "...",
    "reference": "PAY-...",
    "billerCode": "AQUACO",
    "serviceCode": "postpaid",
    "amount": "60.00",
    "fee": "2.50",
    "total": "62.50",
    "currency": "EGP",
    "status": "REFUNDED",
    "failureCode": "BILLER_ACCOUNT_SUSPENDED",
    "failureReason": "That account is suspended at the biller.",
    "billerReference": null
  }
}
```

Decisions and constraints:

- **[Proposed]** Use HTTP 422 for confirmed biller refusal because the existing agent route and tests use 422, and HTTP status 200 would falsely look successful. However, 422 in OpenAPI 1.1.0 is described as "rejected before any money was charged". Since this refusal releases a hold (net zero charge), using 422 with a clear `payment.status: "REFUNDED"` is pragmatic; **[Assumption]** confirm with the API owner whether #61 should align to 200 with `Payment` status `REFUNDED`, or 422 with `PaymentError`. Recommended smallest change: keep 422 and add `failureCode`/`failureReason` to the response; flag the OpenAPI description mismatch in the report.
- `code` should be an OpenAPI `ErrorCode`/`PaymentFailureCode` value. `BILLER_ACCOUNT_SUSPENDED` is the failure code; `PAYMENT_BILLER_REFUSED` currently used by agent route is not in OpenAPI. **[Proposed]** Use `error.code = failureCode` for refusal responses and update existing agent refusal assertion accordingly, or keep `PAYMENT_BILLER_REFUSED` as envelope code and expose `payment.failureCode`. Recommended: keep backward-compatible envelope `code: "PAYMENT_BILLER_REFUSED"` only if consumers depend on it; otherwise prefer `BILLER_REFUSED`/specific `PaymentFailureCode`. This needs one explicit decision before coding.
- If release fails, the handler throws (or returns `REJECTED`), no `REFUNDED` state exists, and the API returns an error (500/502) that does not claim refund. The idempotency record still holds the pending 202 body; a replay returns 202 while the payment is unresolved, consistent with timeout behavior.
- The customer retrieves the same info with `GET /v1/payments/{reference}`: `status: "REFUNDED"`, `failureReason`, proposed `failureCode`, and history entries `SENT_TO_BILLER -> FAILED (BILLER_REFUSED) -> REFUNDED (HOLD_RELEASED)`.
- `billerReference` stays `null` for a refused payment because AquaCo returns no receipt.

---

## 9. Ledger and wallet invariants

### Example: AquaCo `WA-100250` bill 60.00, fixed fee 2.50, customer starts with available `1000.00`

**Before payment:** `available = 1000.00`, `held = 0.00`, `total = 1000.00`.

**After hold commit, before refusal:** payment `SENT_TO_BILLER`, hold `ACTIVE` amount `62.50`, ledger transaction `hold:<paymentId>`:
- `AVAILABLE -62.50` (`HOLD`)
- `HELD +62.50` (`HOLD`)

Wallet: `available = 937.50`, `held = 62.50`, `total = 1000.00`.

**After refusal + release commit:** payment `REFUNDED`, hold `RELEASED` with `released_at` set, ledger transaction `release:<paymentId>`:
- `AVAILABLE +62.50` (`HOLD_RELEASE`, same wallet, `hold_id`, `payment_id`)
- `HELD -62.50` (`HOLD_RELEASE`, same wallet, `hold_id`, `payment_id`)

Wallet: `available = 1000.00`, `held = 0.00`, `total = 1000.00`.

**Must hold:**
- exactly one `hold:<paymentId>` and one `release:<paymentId>` ledger transaction;
- no `capture:<paymentId>` transaction and no `CHARGE`, `FEE_INCOME`, or `COMMISSION` entries;
- no platform fee wallet or biller clearing wallet created for this payment;
- no other wallet (including the agent wallet on an agent payment) changes balance except the hold's own wallet;
- ledger net of `hold:` and `release:` transactions is `0.00`;
- every ledger transaction sums to zero (existing DB check);
- hold amount equals `payment.total`, and the released amount equals the original hold amount;
- a second refusal adds zero ledger entries and leaves balances unchanged.

---

## 10. Audit and state history

### Existing records [Verified]

On refusal inside the outcome transaction:

1. **Payment history (2 rows):**
   - v3: `from SENT_TO_BILLER`, `to FAILED`, `trigger BILLER_REFUSED`, `note = outcome.reason`, `actor_id = system:biller-outcome`, `metadata = { source: 'SYNC' }`.
   - v4: `from FAILED`, `to REFUNDED`, `trigger HOLD_RELEASED`, same note/actor/metadata.
2. **Audit `payment.outcome.applied`:** one row with `outcomeStatus: FAILED`, `source`, `previousStatus`, `currentStatus: REFUNDED`, `version`, `appliedTransitions: 2`, `billerReference`, `reason`. Proposed additions: `failureCode`, `billerReasonCode` (safe code only).
3. **Audit `wallet.hold.released`:** one row with hold id, actor, reason (safe message), correlation id, `paymentId`, `walletId`, `amount`.
4. **Outbox `payment.failed:<paymentId>`:** one row, type `payment.failed`, payload `{ paymentId, reference, customerId, total, reason, billerReference? }`. Proposed addition: `failureCode`. No `payment.completed` row.
5. **Hold row:** `status = RELEASED`, `released_at` set.
6. **Ledger:** release transaction and two `HOLD_RELEASE` entries.

Duplicate/ignored outcomes produce no extra history, audit, ledger, or outbox rows (verified by handler tests for capture; same guards apply to refusal).

### Proposed adjustments

- Store safe mapped message as the history `note` and payment `failure_reason`; store stable `failureCode` in history `metadata.failureCode` and audit details. Do not store raw `ResultMessage`.
- Keep actor as `system:biller-outcome` for SYNC outcomes; source `SYNC`.
- Existing outbox relay publishes `payment.failed`; no new event type or consumer is needed for #61. Ensure refusal does not enqueue `payment.completed`.
- Notification delivery is not implemented; no notification row is created.

---

## 11. Outcome-handler integration

### Verified integration points

- `ExecutePaymentWorkflow` already handles `result.status === 'REFUSED'` when `strategy.refusalStrategy === 'apply_failed'` (used by agent route). It calls `outcomes.applyBillerOutcome({ paymentId, reference, status: 'FAILED', source: 'SYNC', reason })`, checks disposition, and returns 422.
- `BillerOutcomeHandler.applyBillerOutcome` implements `PaymentOutcomePort`, locks the payment, applies transitions, settles hold, writes audit and outbox.
- `BillerOutcomeHandler.applyBillerCallback` and `PaymentRequeryService` call the same `applyBillerOutcome` path for callbacks/re-query.

### Proposed changes

1. **[Proposed]** Change `CreatePaymentService` workflow strategy from `refusalStrategy: 'unsupported'` to `'apply_failed'`, or remove the strategy switch and always handle `REFUSED` generically in `ExecutePaymentWorkflow`. Update `create-payment.service.spec.ts` to assert `applyBillerOutcome` is called with `FAILED` and no capture; keep `ACCEPTED_PENDING` as unsupported (out of scope).
2. **[Proposed]** In `ExecutePaymentWorkflow`, convert the adapter `REFUSED` result through the new mapping:
   - `const mapped = mapRefusalToFailure(result.reasonCode, result.billerReasonCode)`;
   - pass `status: 'FAILED'`, `reason: mapped.customerMessage`, `failureCode: mapped.failureCode`, `billerReasonCode: result.billerReasonCode`.
   - Return refusal response with mapped message/code and payment `status` from handler result (`REFUNDED` on `APPLIED`; for `IGNORED/DUPLICATE` the payment was already refunded; for `FINAL_STATE` indicate current final state, not refunded).
3. **[Proposed]** Extend `PaymentOutcome` (contracts) and `BillerOutcomeHandler` to persist `failureCode`/`billerFailureCode` via `Payment.apply` options, `DrizzlePaymentRepository`, history metadata, and audit details. For `COMPLETED`, clear failure fields as today.
4. **[Proposed]** Apply the same mapping in `ApplyBillerCallbackService` and `PaymentRequeryService`: when a biller returns a refusal reason/code, map to `PaymentFailureCode` and safe message instead of passing raw text. For re-query `NOT_FOUND`, keep current non-definitive behavior unless reconciliation explicitly fails the payment.
5. **[Proposed]** Keep all financial side effects inside the handler; the adapter continues to return only a `BillerPaymentResult` and never touches wallets/ledger.
6. **[Proposed]** Consider a guard in `BillerOutcomeHandler` that when outcome status is `FAILED`, `failureCode` must be present (or default to `BILLER_REFUSED` for legacy callers) so persisted rows always have a code.
7. Existing `recordTimeout`, requery scheduling, and `TIMEOUT` behavior remain unchanged; `TIMEOUT` still never releases.

---

## 12. Integration-test design

### Required real-PostgreSQL integration test [Proposed]

**File:** `apps/api/test/aquaco-refusal.e2e-spec.ts` (new). Follow the structure of `apps/api/test/payment-happy-path.e2e-spec.ts` and `payment-timeout.e2e-spec.ts`.

**Infrastructure (all real):**

- `startPostgresTestDatabase({ migrationsFolder: resolve(import.meta.dirname, '../drizzle') })` → real PostgreSQL 18 container with all migrations.
- `createMockBillers(loadConfig({ ... }))` from `apps/mock-billers/src/app.js` with `AQUACO_PORT: '0'`, zero delays, `SEED_ON_START: 'true'`, `BILL_MODE: 'consumable'`. Use `mock.ports.aquaco` as `AQUACO_BASE_URL`; use `mock.ports.control` for behaviors; inspect `mock.db` for AquaCo payment rows and request log.
- Full Nest `AppModule` started with the env pointing at the test database and mock; real `TokenService`; real `WalletLedgerService`.
- Seed via SQL: customer account, customer wallet funded with `1000.00`, catalog biller `AQUACO` with protocol `SOAP_XML`, a service (for example code `postpaid`, category `WATER`, min/max covering 60.00), input field `accountNumber` with regex `^WA-\d{6}$`, fee policy `FIXED` fee `2.50`.
- No mocked orchestrator adapter, no in-memory DB, no mocked repositories/transactions.

**Main scenario:**

1. Create customer and fund wallet; assert `available 1000.00`, `held 0.00`.
2. Arrange AquaCo refusal with `WA-100250` (seeded `SUSPENDED` → `AQ-106`) or use control `POST /__control/behaviors` with `{ biller: 'AQUACO', operation: 'pay', account_ref: 'WA-100245', fail_with: 'AQ-106', remaining: 1 }`. Prefer the control behavior on an open bill so the refusal code is explicit and deterministic, and verify the mock request. Either way verify the mock returned `AQ-106`.
3. Call `POST /v1/payments` with `Authorization: Bearer <customer token>`, `Idempotency-Key`, body `{ billerCode: 'AQUACO', serviceCode: 'postpaid', customerInputs: { accountNumber: 'WA-100245' } }`.
4. Use a short delay on the mock pay operation (or hook/observer polling) to inspect the committed hold while the request is in flight:
   - payment row `SENT_TO_BILLER`, version 2;
   - hold row `ACTIVE` amount `62.50`;
   - `hold:<paymentId>` ledger entries exist;
   - wallet `available 937.50`, `held 62.50`, `total 1000.00`;
   - no `release:` transaction yet.
5. Await response; assert status 422, body has mapped code/message/status `REFUNDED`, `payment.reference` is present, and `payment.id` matches.
6. Query PostgreSQL:
   - payment row `REFUNDED`, version 4, `failure_reason` equals mapped message, `failure_code` = `BILLER_ACCOUNT_SUSPENDED`, `biller_failure_code` = `AQ-106` (proposed columns);
   - history: v1 INITIATED→FUNDS_HELD, v2 FUNDS_HELD→SENT_TO_BILLER, v3 SENT_TO_BILLER→FAILED (`BILLER_REFUSED`, note mapped message), v4 FAILED→REFUNDED (`HOLD_RELEASED`);
   - hold `RELEASED`, `released_at` not null, `captured_at` null;
   - wallet balances back to `available 1000.00`, `held 0.00`, `total 1000.00`;
   - exactly one `release:<paymentId>` transaction with 2 `HOLD_RELEASE` entries (`AVAILABLE +62.50`, `HELD -62.50`), same wallet, linked to hold/payment; no `capture:<paymentId>`; no `CHARGE`/`FEE_INCOME`/`COMMISSION` entries;
   - `audit_log` has one `payment.outcome.applied` (details include mapped failure code, raw code, `currentStatus: REFUNDED`, `appliedTransitions: 2`) and one `wallet.hold.released`;
   - outbox has exactly one `payment.failed:<paymentId>` with payload reason/code; no `payment.completed` row;
   - AquaCo mock `request_log` has one pay request and `payments` table has one row with `status = 'REFUSED'` and `error_code = 'AQ-106'`.
7. **Duplicate/concurrency assertions** in the same or a second test:
   - replay the same `POST /v1/payments` with same `Idempotency-Key`; response equals original, table counts unchanged;
   - invoke `BillerOutcomeHandler.applyBillerOutcome` twice concurrently and once sequentially for the same refused payment id; assert one `APPLIED`, remaining `IGNORED/DUPLICATE`, one release transaction, one release audit, balances unchanged and never double-credited;
   - a refusal outcome after `COMPLETED` returns `IGNORED/FINAL_STATE`; after `REFUNDED` returns `IGNORED/DUPLICATE`.
8. Optional in the same file: verify `GET /v1/payments/{reference}` returns `status: "REFUNDED"`, `failureReason`, proposed `failureCode`, and the four history entries.
9. Assert the late side of the mock (no callback in AquaCo) does not add anything.

**Timeouts:** use short AquaCo mock delay settings and let e2e timeouts mirror payment tests; test must be deterministic and not depend on a 2–4 second default delay.

---

## 13. Failure and concurrency analysis

| Failure / race | What commits | What rolls back | User/API result |
|---|---|---|---|
| AquaCo explicit refusal, normal path | payment `REFUNDED`, 2 history rows, hold `RELEASED`, release ledger+audit, outcome audit, `payment.failed` outbox | — | 422 refusal with mapped message/code; detail shows `REFUNDED` |
| Refusal processed twice after commit | First commit only | Second transaction no-op (status final) | First response; duplicate ignored |
| Concurrent duplicate refusals | Both wait on payment row lock; one commits, other sees final state | Nothing additional | One `APPLIED`, one `IGNORED/DUPLICATE` |
| Refusal after `COMPLETED` | Existing completion stays | Refusal transition rejected/ignored | Completion unchanged, no release |
| Refusal after `REFUNDED` | Existing refund stays | No release | `IGNORED/DUPLICATE` |
| Refusal after `UNKNOWN` | `UNKNOWN -> FAILED -> REFUNDED` in one tx, hold release | — | Refunded once |
| Release fails inside handler tx (hold missing, hold already captured, audit insert fails, DB connection error) | Nothing | Payment save, history, release, ledger, audit, outbox | Handler throws/returns `REJECTED`; payment stays previous non-final state with active hold; no false `REFUNDED` |
| Payment state save fails after release logic | Nothing (rollback) | Same | Retryable |
| Duplicate hold release attempted directly | No new rows; `REPLAY` or `HOLD_ALREADY_CAPTURED` | — | Idempotent/handled |
| `TIMEOUT` / malformed response / HTTP 5xx | Payment `UNKNOWN`, hold stays `ACTIVE` | No release | 202 pending; never refunded blindly |
| Connection refused before send | Refused `BILLER_UNAVAILABLE` → release | — | Refunded once (safe because request never reached biller) |
| Customer route refusal before fix | Hold stays `ACTIVE`, payment `SENT_TO_BILLER`, 502 | — | **[Gap]** fixed by #61 |

Note: a row lock on the payment serializes outcome handling, but exactly-once release also relies on hold status guard, unique `holds.payment_id`, unique `ledger_transactions.reference`, and unique hold status update. All are inside the same PostgreSQL transaction; there is no distributed transaction boundary.

---

## 14. File impact analysis

### Existing files expected to change [Proposed]

| File | Change |
|---|---|
| `apps/api/src/modules/payment-orchestration/application/create-payment.service.ts` | Enable refusal handling (`refusalStrategy: 'apply_failed'`). |
| `apps/api/src/modules/payment-orchestration/application/payment-workflow.ts` | Map `REFUSED` to safe failure code/message, pass to outcome handler, return refusal response with payment status/failure info; check handler result. |
| `apps/api/src/modules/payment-orchestration/application/payment-creation.types.ts` | Extend response/error body types for refusal (`failureCode`, `failureReason`, `payment` or status). |
| `apps/api/src/modules/biller-integration/application/biller-adapter.types.ts` | Add `ACCOUNT_SUSPENDED` and optional `billerReasonCode` on REFUSED. |
| `apps/api/src/modules/biller-integration/infrastructure/aquaco/aquaco.adapter.ts` | Map `AQ-106` and preserve validated raw code; update messages/fallback. |
| `apps/api/src/modules/payments/domain/payment.ts` | Persist/clear `failureCode` and `billerFailureCode` in aggregate/options/snapshot. |
| `apps/api/src/modules/payments/domain/payment-failure-reason.ts` (new) | Canonical `RefusalReason` → `PaymentFailureCode` → customer message mapping + safe fallback. |
| `apps/api/src/modules/payments/application/biller-outcome.handler.ts` | Pass failure code fields to aggregate/history/audit/outbox; keep atomic `FAILED -> REFUNDED`; safe reason handling. |
| `apps/api/src/modules/payments/application/biller-outcome.port.ts` | No interface change needed if `PaymentOutcome` carries fields; history metadata path updates. |
| `apps/api/src/modules/payments/application/apply-biller-callback.service.ts` | Map callback failure code/reason through shared mapping. |
| `apps/api/src/modules/payment-orchestration/application/payment-requery.service.ts` | Map re-query refusal through shared mapping. |
| `apps/api/src/modules/payments/infrastructure/payment.schema.ts` | Add `failure_code` and `biller_failure_code` columns. |
| `apps/api/src/modules/payments/infrastructure/drizzle-payment.repository.ts` | Persist/read new failure columns. |
| `apps/api/src/modules/payments/application/payment-query.port.ts`, `.../api/payment-query.mapper.ts`, `.../infrastructure/drizzle-payment-query.adapter.ts`, `.../api/payment-query.mapper.spec.ts` | Select and expose `failureCode` in detail view/response. |
| `packages/contracts/src/types.ts` | Add `PaymentFailureCode` type, optional failure fields on `PaymentOutcome`/`PaymentFailed`, shared with web. Regenerate declarations per `paylink-contracts` skill. |
| `apps/api/test/payment...` unit/e2e specs | Update `create-payment.service.spec.ts` refusal expectation; extend `biller-outcome.handler.spec.ts`; add `aquaco.adapter.spec.ts` cases; add new refusal e2e. |
| `apps/api/test/contracts/biller-adapter.contract.ts` | Allow optional `billerReasonCode` on REFUSED results; keep canonical shape assertions. |
| `apps/api/test/agent-payment.e2e-spec.ts` | Adjust expected refusal body only if response shape/code changes; keep refund assertions. |
| `docs/plans/...` or OpenAPI/web generated types (only if the team updates 1.1.0 schema) | Add `failureCode` to `PaymentDetail` and align 422 description/refusal response; not required if API keeps additive response. |

### New files expected [Proposed]

- `apps/api/test/aquaco-refusal.e2e-spec.ts` — required real-PostgreSQL + real AquaCo mock integration test.
- One Drizzle migration under `apps/api/drizzle/<timestamp>_payment_failure_code/migration.sql` (following existing migration naming and reviewed SQL checks) adding `failure_code` and `biller_failure_code` nullable columns. No new tables.
- `apps/api/src/modules/payments/domain/payment-failure-reason.ts` and its spec.
- Optional unit spec for AquaCo `AQ-106` mapping in existing `aquaco.adapter.spec.ts` (no new file needed).

No controller changes are expected for `POST /v1/payments`; the workflow returns the HTTP response. No wallet repository changes are expected because `releaseHold` is reused.

---

## 15. Test plan

### Unit tests [Proposed]

1. **Refusal classification (`aquaco.adapter.spec.ts`)**
   - `AQ-101` → `REFUSED`/`INVALID_ACCOUNT`, `billerReasonCode: "AQ-101"`.
   - `AQ-102` → `AMOUNT_NOT_ACCEPTED`; `AQ-103` → `BILL_ALREADY_PAID`; `AQ-106` → new `ACCOUNT_SUSPENDED`; `AQ-104`/`AQ-105` (200 response)/`AQ-199`/unknown → `REJECTED_BY_BILLER`.
   - HTTP 500 / malformed XML / timeout → `TIMEOUT` (no refusal).
   - HTTP 4xx → `REFUSED`/`REJECTED_BY_BILLER`.
   - unreachable connection → `REFUSED`/`BILLER_UNAVAILABLE`.
2. **Shared mapping (`payment-failure-reason.spec.ts`)**
   - Every canonical reason maps to exactly one OpenAPI `PaymentFailureCode` and expected safe message.
   - Unknown raw code falls back safely with `BILLER_REFUSED`; raw code never appears in customer message.
   - Messages contain no technical terms/URLs/stack data.
3. **Workflow/orchestrator (`create-payment.service.spec.ts`, `payment-workflow.spec` if added)**
   - Customer `REFUSED` calls `applyBillerOutcome` with status `FAILED`, mapped reason/code; returns 422; does not throw `PAYMENT_RESULT_UNSUPPORTED`.
   - `ACCEPTED_PENDING` still not completed/captured (unsupported path retained for async billers).
   - Timeout still records `UNKNOWN`, schedules requery, never releases.
   - Release failure/rejected outcome from handler does not return refunded response.
4. **Outcome handler (`biller-outcome.handler.spec.ts`)**
   - `FAILED` from `SENT_TO_BILLER` and `UNKNOWN` yields `REFUNDED`, `appliedTransitions: 2`, `failureCode` persisted/cleared correctly.
   - Duplicate, concurrent duplicate, final-state, stale version cases return expected dispositions and never double-settle.
   - `COMPLETED` clears failure fields.
5. **Domain (`payment.spec.ts`)**
   - Failure code/message set on `FAILED`, preserved on `REFUNDED`, cleared on `COMPLETED`.

### Integration tests [Proposed]

6. **`aquaco-refusal.e2e-spec.ts`** as described in section 12 (main path + replay + concurrency + detail lookup).
7. **Focused real-Postgres tests in existing style** (could be in `aquaco-refusal.e2e-spec.ts` or a separate file):
   - Each mapped AquaCo reason code via `x-mock`/control: `AQ-101` (may require bypassing inquiry or status path), `AQ-102` (change bill between inquiry and pay or seed smaller bill), `AQ-103`, `AQ-106`; at minimum `AQ-101`, `AQ-102`, `AQ-103`, `AQ-106` per mock.
   - Unknown/unmapped refusal code (for example `fail_with: "AQ-999"` or test string) → safe fallback `BILLER_REFUSED` message/code, raw code retained in audit/persisted raw column.
   - Refusal arriving after `UNKNOWN`: create payment that times out into `UNKNOWN`, then apply refusal outcome (or query status returning refusal) → `REFUNDED`, release once.
   - Refusal after `COMPLETED` and after `REFUNDED`: ignored, balances unchanged.
   - Release failure/retry: force audit or hold failure inside a handler-level Postgres test, assert rollback, then retry succeeds and produces one release.
8. **Regression tests**
   - Existing `payment-happy-path.e2e-spec.ts` (ElectroCo success) must still pass: hold capture, fee, biller clearing, audit, outbox, idempotent replay.
   - Existing `payment-timeout.e2e-spec.ts`: timeout keeps hold `ACTIVE`, stays `UNKNOWN`, 202 replay, no release/capture.
   - Existing `agent-payment.e2e-spec.ts`: refusal still releases agent hold with zero commission; update assertions only if refusal response changes.
   - Existing `biller-adapter.contract.spec.ts` / `electroco-mock.e2e-spec.ts`: contract update for optional `billerReasonCode` does not weaken checks for other adapters.
9. **Contract/schema checks**
   - `apps/api/test/openapi-contract.spec.ts` still passes after any response/OpenAPI alignment.
   - Migration applies cleanly from scratch in Postgres testcontainer; existing rows keep null failure codes.

### Test command expectations

Run affected unit tests during TDD, then `pnpm --filter api test` and `pnpm --filter api check-types` / `lint` / `build`; run e2e tests that require Docker only where the environment supports testcontainers (existing project convention; document if Docker is unavailable).

---

## 16. Implementation order (TDD)

1. **Investigate/confirm baseline:** run existing focused tests for payment outcome, automation workflow, AquaCo adapter, and timeout to record current green state.
2. **Add failing adapter mapping tests:** AquaCo `AQ-106` and raw code preservation; unknown fallback; ensure timeouts still `TIMEOUT`.
3. **Add failing mapping tests:** canonical reason → OpenAPI failure code + customer message; safe fallback.
4. **Add failing domain/outcome tests:** persist `failureCode`/`billerFailureCode`, history/audit/outbox details, clear on completion; duplicate/concurrent/final guard.
5. **Add failing workflow tests:** customer `REFUSED` routes through `applyBillerOutcome(FAILED)` and returns mapped 422/refund response; timeout unchanged.
6. **Add failing real-Postgres + real-AquaCo integration test:** main refusal scenario with hold committed before biller call, `FAILED`/`REFUNDED` history, exactly one release, balances, ledger, audit, outbox, replay.
7. **Add focused e2e tests:** unknown code fallback, refusal after `UNKNOWN`, duplicate concurrent outcome, refusal after final state, release failure/retry, plus regressions for happy path/timeout.
8. **Run tests and confirm failures are for missing #61 behavior**, not fixture/env errors.
9. **Implement smallest changes in order:**
   - contracts/domain mapping and aggregate fields;
   - migration + Drizzle repository/persistence;
   - AquaCo adapter canonical reason/raw code;
   - outcome handler persistence/audit/outbox;
   - workflow/customer refusal wiring and response;
   - callback/requery mapping.
10. **Run focused tests until green**, then the full applicable suite.
11. **Verify migration, formatting, lint, typecheck, build, and repository CI commands**; update docs/report if required by repo convention.
12. Do not weaken or remove financial assertions from existing tests.

---

## 17. Risks and unresolved questions

### Verified facts vs assumptions

- **[Verified]** Existing multi-source outcome handler already implements atomic `FAILED` + `REFUNDED` with release; no new release pipeline should be built.
- **[Verified]** AquaCo mock refusal codes and seeded accounts are as listed in section 7.
- **[Verified]** Customer route currently lacks refusal handling; this is the primary gap.
- **[Verified]** No `failure_code` column or raw biller code exists in payment persistence/contracts today.
- **[Assumption]** Product accepts that `FAILED` is a history transition and `REFUNDED` is the single persisted final state committed atomically with release, rather than a durable committed `FAILED` state visible between two transactions. If not, a separate compensation state/transaction is required and is significantly larger.
- **[Assumption]** Confirmed refusal HTTP response should remain 422 (existing agent behavior) and include mapped code/message; OpenAPI 1.1.0's 422 description and `PaymentError` shape may need a small clarification.
- **[Assumption]** Which envelope code should be used: existing `PAYMENT_BILLER_REFUSED` (not in 1.1.0 spec) versus OpenAPI `PaymentFailureCode` (`BILLER_REFUSED`, `BILLER_ACCOUNT_SUSPENDED`, etc.). Need one decision before response code is frozen.
- **[Assumption]** `BILL_ALREADY_PAID` has no dedicated OpenAPI `PaymentFailureCode`; mapping it to `BILLER_REFUSED` is a safe fallback unless adding a code to the contract is approved. Same for `BILLER_UNAVAILABLE` customer wording.
- **[Assumption]** Storing raw biller reason code on payment/audit is permitted by data-retention conventions; it is a short validated code, not a raw payload. If policy forbids it on the payment row, keep it in audit/logs only.
- **[Assumption]** `fail_with` on the real AquaCo mock accepts arbitrary codes including `AQ-106`; verified route passes `failWith` through payment service, but e2e should confirm control payload handling for AquaCo.

### Risks

- **Response contract drift:** `PAYMENT_BILLER_REFUSED` and old error envelope already differ from OpenAPI 1.1.0 (`docs/api-gap-report.md`). Changing the refusal body may affect web clients and existing agent tests; keep additive fields where possible.
- **Callback/requery raw text:** other sources could still write raw messages into `failure_reason` if not all paths use the mapping. Cover with tests and centralize mapping in payments.
- **Duration of e2e:** AquaCo mock default delay is 2–4 seconds; configure `AQUACO_MIN_DELAY_MS=0`, `AQUACO_MAX_DELAY_MS=0` in e2e config like existing tests to keep the suite fast.
- **Docker/testcontainers:** real e2e requires Docker; if unavailable in CI locally, integration verification is blocked.
- **Concurrency test flakiness:** rely on handler-level concurrent calls with real Postgres rather than timing-dependent HTTP concurrent requests; avoid sleep-based assertions where possible (existing timeout test uses controlled delay).
- **Migration ordering:** existing migrations include recent `payment_paying_account_and_wallet`; new migration must be additive/nullable for historical rows and follow project migration review rules.

### Resolved questions (owner approved 2026-12-17)

1. Atomic `FAILED`+`REFUNDED` history in one transaction is approved; no durable committed `FAILED` state is required between transactions.
2. Confirmed refusal keeps HTTP 422 and uses the OpenAPI `PaymentError` shape with top-level `code` from `PaymentFailureCode`, mapped `message`, `timestamp`, and `payment` (status `REFUNDED`, `failureCode`, `failureReason`).
3. `ACCOUNT_SUSPENDED` added to canonical `RefusalReason`, validated raw `billerReasonCode` added to adapter result, and migration adds `failure_code` + `biller_failure_code`: approved.
4. `BILL_ALREADY_PAID` and `BILLER_UNAVAILABLE` map to `BILLER_REFUSED`: approved; no new OpenAPI failure codes added.
5. `GET /v1/payments/{reference}` adds `failureCode`, and web/API OpenAPI specs are updated in the same change: approved.

---

## 18. Acceptance checklist

- [x] Customer payment to AquaCo reaches refusal path through normal `POST /v1/payments`; no `PAYMENT_RESULT_UNSUPPORTED` 502 remaining.
- [x] Hold is committed and `ACTIVE` before `AquaCoAdapter.pay` is called.
- [x] Real AquaCo mock receives one `PayBillRequest`; explicit refusal is classified `REFUSED`, not `TIMEOUT`/`UNKNOWN`.
- [x] Confirmed refusal produces payment history `SENT_TO_BILLER -> FAILED` (`BILLER_REFUSED`) then `FAILED -> REFUNDED` (`HOLD_RELEASED`).
- [x] `REFUNDED` is committed only in the transaction where release succeeds; release failure leaves payment non-final with hold active and no false refund response.
- [x] Original hold wallet receives `AVAILABLE +amount` and `HELD -amount`; exactly one `release:<paymentId>` transaction with `HOLD_RELEASE` entries; hold `RELEASED`; no capture/charge/fee/commission entries.
- [x] Wallet final balances correct; no other wallet affected; release uses original hold wallet/amount.
- [x] Actual AquaCo reason code mapping table implemented (including `AQ-106` and safe unknown fallback); raw code retained only per conventions; no raw biller message/internal data exposed.
- [x] Customer-facing message returned in API refusal response and retrievable through payment detail; stable failure code persisted/returned.
- [x] Audit records `payment.outcome.applied` and `wallet.hold.released`; outbox has one `payment.failed`; no `payment.completed`/false success event.
- [x] Duplicate sequential/concurrent refusal, refusal after `REFUNDED`, and refusal after `COMPLETED` cause no duplicate release/ledger/balance change.
- [x] Replaying the creation request with same `Idempotency-Key` returns same refusal response and creates no new rows.
- [x] Real-PostgreSQL + real-AquaCo-mock integration test passes with all assertions in section 12.
- [x] Regression tests for ElectroCo happy path and timeout (hold intact) pass.
- [x] Migration, typecheck, lint, build, and applicable full test suite pass without weakened assertions.

---

## 19. Architecture diagram

```mermaid
sequenceDiagram
    autonumber
    participant Client
    participant API as API / Payment Orchestrator<br/>(CreatePaymentService + ExecutePaymentWorkflow)
    participant DB as PostgreSQL<br/>(payments, holds, ledger, audit, outbox)
    participant Wallet as Wallet Hold/Ledger<br/>(holdFunds / releaseHold)
    participant AquaCo as AquaCo Mock / Adapter<br/>(apps/mock-billers + AquaCoAdapter)
    participant Outcome as Refusal Classification +<br/>BillerOutcomeHandler

    Client->>API: POST /v1/payments + Idempotency-Key (AQUACO, accountNumber)
    API->>AquaCo: inquire GetBillRequest
    AquaCo-->>API: FOUND amountDue
    API->>DB: BEGIN: create payment INITIATED
    API->>Wallet: holdFunds(paymentId, payingWalletId, total)
    Wallet->>DB: lock wallet, check balance, insert hold ACTIVE + HOLD entries + audit
    API->>DB: history INITIATED->FUNDS_HELD->SENT_TO_BILLER, save pending 202
    DB-->>API: COMMIT (hold durable before biller call)
    API->>AquaCo: pay PayBillRequest (reference, account, amount)
    AquaCo-->>API: PayBillResponse ResultCode AQ-106 (explicit refusal)
    API->>Outcome: classify REFUSED -> failureCode BILLER_ACCOUNT_SUSPENDED + safe message
    Outcome->>DB: BEGIN; lock payment FOR UPDATE
    Outcome->>DB: apply FAILED (BILLER_REFUSED) then REFUNDED (HOLD_RELEASED); guarded save + history v3/v4
    Outcome->>Wallet: releaseHold(paymentId) in same transaction
    Wallet->>DB: lock wallet + hold, HOLD_RELEASE ledger pair, hold ACTIVE->RELEASED, release audit
    Outcome->>DB: payment.outcome.applied audit + outbox payment.failed
    DB-->>Outcome: COMMIT (or full rollback if release/audit fails)
    Outcome-->>API: disposition APPLIED, currentStatus REFUNDED
    API-->>Client: 422 refusal with mapped message, failureCode, payment.status REFUNDED
    Client->>API: GET /v1/payments/{reference}
    API->>DB: read payment + history
    API-->>Client: status REFUNDED, failureCode, failureReason, history FAILED->REFUNDED
```
