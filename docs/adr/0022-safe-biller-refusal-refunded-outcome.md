# 0022. Safe biller refusal mapping and atomic `REFUNDED` outcome

- Status: Accepted
- Date: 2026-12-17
- Issue: #61 (Payment refusal path: `FAILED` → `REFUNDED` with a clear reason)
- Modules: `apps/api/src/modules/biller-integration`,
  `apps/api/src/modules/payments`, `apps/api/src/modules/payment-orchestration`,
  `packages/contracts`

## Context

A customer payment that reaches a biller and is explicitly refused must end in
`REFUNDED` with the customer's hold released exactly once and a clear,
customer-safe reason. Before #61, the customer route threw `502
PAYMENT_RESULT_UNSUPPORTED` for a refusal, the agent route returned raw adapter
text under `PAYMENT_BILLER_REFUSED`, and no stable failure code or raw validated
biller reason code was persisted. Callback and re-query paths could also write
raw biller text into `failure_reason`.

The owner approved these decisions before implementation:

1. Atomic `FAILED` + `REFUNDED` in one transaction is acceptable.
2. Use the project OpenAPI `PaymentError` response shape for confirmed refusals.
3. Add `ACCOUNT_SUSPENDED`, persist the validated raw biller reason code, and
   add the failure-code columns.
4. Map `BILL_ALREADY_PAID` and `BILLER_UNAVAILABLE` to `BILLER_REFUSED` and add
   `failureCode` to `PaymentDetail`.

## Decision

### 1. Refusal mapping lives in the payments domain

`apps/api/src/modules/payments/domain/payment-failure-reason.ts` maps every
canonical `RefusalReason` to one OpenAPI `PaymentFailureCode` and one fixed
customer message. Unknown or unmapped reasons fall back safely to
`BILLER_REFUSED` / `The biller refused this payment.`.

AquaCo `AQ-106` maps to `ACCOUNT_SUSPENDED` → `BILLER_ACCOUNT_SUSPENDED`.
`BillerPaymentResult` carries an optional validated `billerReasonCode`
(`/^[A-Z0-9_-]{1,32}$/`) so the adapter can preserve a short raw code without
exposing raw messages, XML, or stack traces. `ACCOUNT_SUSPENDED` was added to
the canonical refusal reasons and ElectroCo's helper mapping.

### 2. Atomic outcome and exactly-once release

`ExecutePaymentWorkflow` routes customer and agent refusals through
`BillerOutcomeHandler.applyBillerOutcome` with status `FAILED`, source `SYNC`,
the mapped failure code, the validated raw biller code, and the safe message.
The existing handler locks the payment, applies `SENT_TO_BILLER → FAILED` and
`FAILED → REFUNDED` (history v3 and v4) and calls `WalletHoldService.releaseHold`
inside the same transaction. The hold becomes `RELEASED`; one
`release:<paymentId>` ledger transaction contains the `HOLD_RELEASE` pair
(`HELD -total`, `AVAILABLE +total`). No `CHARGE`, `FEE_INCOME`, or `COMMISSION`
entry is written, and no `payment.completed` event is enqueued.

Duplicate, concurrent, and already-final outcomes are ignored by the existing
version/status guards, so they produce no extra release, ledger row, history
row, audit row, or outbox row.

### 3. Safe failure persistence

`payments.payment` gains nullable `failure_code varchar(64)` and
`biller_failure_code varchar(32)`. The `Payment` aggregate persists, rehydrates,
and clears both fields on completion. `FailureCode` is stored in payment
history metadata and audit `payment.outcome.applied` details; the validated raw
code is stored only in `biller_failure_code` and audit
`details.billerReasonCode`. The outbox payload for `payment.failed:<paymentId>`
also includes `failureCode`.

`ApplyBillerCallbackService` and `PaymentRequeryService` use the same safe
mapping, and the handler defaults a missing failure code to `BILLER_REFUSED`
for legacy callers.

### 4. API and OpenAPI contract

Confirmed refusals return HTTP 422 with the OpenAPI `PaymentError` shape:

```json
{
  "code": "BILLER_ACCOUNT_SUSPENDED",
  "message": "That account is suspended at the biller.",
  "timestamp": "...",
  "payment": {
    "id": "...",
    "reference": "...",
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

Agent refusals include `"commission": "0.00"`. The Swagger decorators document
this schema for both `POST /v1/payments` and `POST /v1/agent/payments`.
`GET /v1/payments/{reference}` exposes persisted `failureCode` alongside
`failureReason`.

`packages/contracts` adds `PaymentFailureCode` and optional additions to
`PaymentOutcome` (`failureCode`, `billerReasonCode`) and `PaymentFailed`
(`failureCode`). `apps/web/openapi/openapi.json` allows `PaymentError.code` to
be a `PaymentFailureCode` for confirmed refusals and adds `failureCode` to
`PaymentDetail`. `docs/openapi.json` is regenerated from the API decorators.

### 5. Idempotent replay

The idempotency record stores the original 422 refusal body. Replaying the same
`Idempotency-Key` returns the same body without a second payment, hold, biller
call, ledger entry, audit row, or outbox row.

## Verification

- Unit tests cover mapping and fallback, adapter raw codes, aggregate
  persistence/clearing, outcome handler metadata, callback and re-query mapping,
  customer and agent refusal orchestration, and detail mapping.
- `apps/api/test/aquaco-refusal.e2e-spec.ts` uses real PostgreSQL and the real
  in-process AquaCo mock to verify in-flight hold, safe 422 response, persisted
  `REFUNDED` v4 with `failure_code`/`biller_failure_code`, history v3/v4,
  released hold, exactly one release ledger pair, unchanged balances, audit and
  outbox rows, detail lookup, idempotent replay, concurrent duplicate outcomes,
  and unknown-code fallback.
- `agent-payment`, `payment-outcome`, `payment-happy-path`, and
  `payment-timeout` e2e tests pass for regression.
- `openapi-contract.spec.ts` passes against regenerated `docs/openapi.json`.
