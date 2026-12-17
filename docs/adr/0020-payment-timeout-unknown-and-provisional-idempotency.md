# 0020. Payment timeout as UNKNOWN with held funds and provisional idempotency

- Status: Accepted
- Date: 2026-12-17
- Issue: #57 (ElectroCo timeout must leave the payment processing and the hold intact)
- Modules: `apps/api/src/modules/payments`,
  `apps/api/src/modules/payment-orchestration`

## Context

The ElectroCo adapter already aborts a biller payment read at the configured
10-second timeout and returns `{ status: "TIMEOUT" }`. That result means the
outcome is uncertain: the biller may have accepted the payment even though
PayLink did not receive the answer. The mock's `after` delay makes this
concrete: it inserts and accepts the biller payment immediately, then delays
the HTTP response for 12 seconds.

Before this decision, `CreatePaymentService` treated every non-`PAID` result as
an unsupported gateway result and threw an error. `BillerOutcomeHandler`
ignored incoming `UNKNOWN` outcomes, so no timeout was persisted. Idempotency
released the key when the handler threw, allowing a retry to create a second
payment.

## Decision

### 1. Recorded timeout is a dedicated transition, not a general outcome

`BillerOutcomeHandler.recordTimeout(paymentId, reference)` is a dedicated
timeout-recording operation separate from `applyBillerOutcome`. It locks the
payment and, only from `SENT_TO_BILLER`, applies the existing
`BILLER_TIMEOUT` trigger to reach `UNKNOWN`. It writes the version/status
guarded save, history row and one `payment.outcome.applied` audit row in the
same transaction.

It never calls wallet settlement and never enqueues an outbox message. No
`payment.unknown` event contract exists, and the hold must remain reserved.
The existing general outcome path still ignores incoming `UNKNOWN` so arbitrary
callers cannot mark an in-flight payment unknown.

### 2. Post-call transaction boundary

The timeout transaction opens only after the adapter has returned `TIMEOUT`.
No database transaction or row lock is held during the biller wait. The
creation transaction already committed `SENT_TO_BILLER` version 2, the hold,
the hold ledger pair and the hold audit before the call.

### 3. API response: 202 with truthful UNKNOWN

`POST /v1/payments` returns HTTP 202 when the timeout was recorded. The body
uses the existing payment response shape with `status: "UNKNOWN"` and
`billerReference: null`. It does not claim `COMPLETED`, `SENT_TO_BILLER` or
`FAILED`. The controller sets the status from the service result so idempotent
replay preserves 202 rather than changing it to 200.

### 4. Provisional idempotent response in the creation transaction

The creation transaction binds a provisional `{ status: 202, body: UNKNOWN }`
response to the idempotency key in the same commit as the payment and hold.
Idempotency treats an `IN_PROGRESS` record with a response as a replayable
processing result: it never reclaims or reruns that key, even after the lease
expires. The store's `reclaim` update also refuses any row carrying a response,
and duplicates that started waiting before the commit surface that response on
their next poll. A duplicate while the biller call is running gets the
processing result and cannot create a second payment.

On handler failure after the provisional response exists, the key is retained
rather than released. This closes the duplicate-payment window when timeout
persistence fails after the external call. Errors before the creation
transaction still release the key as before.

### 5. No schema migration or new status

`UNKNOWN`, `BILLER_TIMEOUT`, the status check constraint, history and audit
shapes already exist. Idempotency reuses its existing response columns while
the record remains `IN_PROGRESS`. No migration, new status, new event or new
dependency is introduced.

## Consequences

- Funds stay held until a later re-query, callback or reconciliation applies a
  confirmed (`COMPLETED`) or refused (`FAILED -> REFUNDED`) outcome through the
  existing `BillerOutcomeHandler`.
- A late mock success after PayLink has timed out is not applied by the
  ElectroCo adapter or mock; no callback exists for that path.
- Scheduled re-query at 1, 5 and 15 minutes remains a separate worker concern.
- Replaying the key after a timeout returns the stored 202 processing result
  without a new payment, hold, biller call, history or audit row.

## Verification

`apps/api/test/payment-timeout.e2e-spec.ts` uses real PostgreSQL with
migrations, production Nest wiring, the real ElectroCo adapter configured at
10,000 ms, and the real in-process mock configured with a 12,000 ms `after`
delay. It proves committed `SENT_TO_BILLER` and released locks during the wait,
202 `UNKNOWN` at the timeout, unchanged balances and ACTIVE hold, history and
audit without outbox rows, replay with the same 202 body and no extra mock
call, and no change after the mock's late 12-second completion.
