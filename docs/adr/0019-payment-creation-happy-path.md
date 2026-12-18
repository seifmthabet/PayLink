# 0019. Fresh-quote customer payment creation and the happy path

- Status: Accepted
- Date: 2026-12-17
- Issue: #56 (customer ElectroCo successful payment happy path)
- Modules: `apps/api/src/modules/payment-orchestration`,
  `apps/api/src/modules/payments`, `apps/api/src/modules/wallets`,
  `apps/api/src/modules/biller-catalog`, `apps/api/src/modules/fees`,
  `apps/api/src/modules/biller-integration`

## Context

Issue #55 introduced a stateless bill inquiry that returns a short-lived quote
and explicitly does not persist it. The planned payment request
`{ inquiryId }` therefore cannot work: no stored quote exists, and ADR 0018
assigned payment-time revalidation, fresh biller quoting, fee calculation and
catalog minimum/maximum enforcement to payment creation.

Payments, wallet holds/capture, the biller outcome handler, idempotency,
audit and the transactional outbox already exist. `BillerIntegrationModule`
imports `PaymentsModule`, so `PaymentsModule` cannot import the biller adapter
factory without creating a module cycle.

## Decision

### 1. Fresh-quote request contract

`POST /v1/payments` (customer role only) accepts a strict body with:

- required `billerCode` and `serviceCode`;
- required `customerInputs` (string map) validated against the catalog;
- optional `inquiryId` as correlation only.

Client-provided money fields are rejected. The orchestrator validates the
catalog service and inputs, resolves the biller adapter by code, re-runs
`inquire` outside any transaction, enforces the fresh bill amount against the
catalog `minAmount`/`maxAmount` using `Money`, and recalculates the fee with
`FeeCalculationService` and `Money.add`/`round(2)`.

### 2. Idempotency identity

The payment handler is wrapped by the existing `IdempotencyService` using the
authenticated account id and the required `Idempotency-Key` header. The
request hash covers only `billerCode`, `serviceCode` and canonicalized
`customerInputs`; `inquiryId` never changes the hash or payment intent.
Completed duplicates replay the stored response without catalog validation,
inquiry, payment creation, hold, ledger, audit, outbox or biller calls.

### 3. Customer commission is zero

Customer-initiated payments set `commission = 0.00` regardless of the fee
quote's commission field. The platform receives the full effective service
fee (`fee - commission = fee`). The customer response contains `id`,
`reference`, `billerCode`, `serviceCode`, `amount`, `fee`, `total`, `currency`,
`status: "COMPLETED"` and `billerReference`; it omits `commission`, customer
inputs and internal wallet details.

### 4. Orchestration module composes public ports

A separate `PaymentOrchestrationModule` imports `PaymentsModule`,
`WalletsModule`, `BillerCatalogModule`, `FeesModule` and
`BillerIntegrationModule`. Its framework-free `CreatePaymentService` uses only
public module exports. `PaymentsModule` remains unaware of concrete biller
providers, and no second settlement path is introduced.

### 5. Transaction split and lock order

Creation uses a new `PAYMENT_CREATION_TRANSACTION_PORT` owned by
`PaymentsModule` and implemented by `DrizzlePaymentCreationTransaction`. One
transaction commits:

1. the payment row at `INITIATED` version 0;
2. the wallet hold, hold ledger pair and `wallet.hold.succeeded` audit through
   `WalletHoldPort.holdFunds(..., { transaction })`;
3. history rows for `INITIATED -> FUNDS_HELD` (v1) and
   `FUNDS_HELD -> SENT_TO_BILLER` (v2), with the row saved at version 2.

`holdFunds` keeps its standalone own-transaction behavior while accepting an
optional outer transaction. The transaction commits before the orchestrator
calls `adapter.pay`, so no database transaction or payment/wallet/hold row
lock is held during the external call. Lock order is payment row, then wallet
row, then hold row.

Completion after a `PAID` result goes exclusively through the existing
synchronous call to `BillerOutcomeHandler.applyBillerOutcome`. That handler's
existing transaction locks the payment, applies `BILLER_CONFIRMED`, captures
the hold through `captureHold`, creates the capture ledger entries and system
wallets, writes `wallet.hold.captured` and `payment.outcome.applied` audits,
and enqueues `payment.completed` in the outbox atomically.

### 6. Non-PAID results

Only `PAID` maps to `COMPLETED`. `REFUSED` follows the refusal/refund flow,
`TIMEOUT` records `UNKNOWN` with HTTP 202, and `ACCEPTED_PENDING` returns HTTP
202 with status `SENT_TO_BILLER` while the payment stays `SENT_TO_BILLER` and
the hold stays `ACTIVE` until the biller callback resolves it. None of these
outcomes capture, complete or silently release the hold. Any other unsupported
adapter result fails with `PAYMENT_RESULT_UNSUPPORTED` (HTTP 502). There is no
hidden feature flag.

### 7. Persist service identity without coupling schemas

`payments.payment` gains a nullable `service_id` uuid column, with a
cross-schema foreign key to `catalog.biller_services(id)` added only in the
reviewed migration SQL. New payments always set it; historical rows remain
`NULL` with no backfill. `Payment` gains optional immutable `serviceId` and
the row/snapshot mappers persist it. Raw customer inputs are never stored in
`bill_account_ref`, which remains `NULL`, or written to audit, logs,
idempotency storage or payment history.

## Verification

`apps/api/test/payment-happy-path.e2e-spec.ts` runs against real PostgreSQL
with the real migrations, production Nest wiring, the real ElectroCo adapter
and the in-process ElectroCo mock. A deterministic `after` delay pauses the
biller call while an independent PostgreSQL connection proves the committed
`SENT_TO_BILLER` row, history, hold, ledger entries, balances and hold audit
are visible with locks released, and fails if the HTTP promise already
settled. It then asserts completion, capture allocation, audits, outbox,
mock request counts and idempotent replay without duplicate rows or calls.
