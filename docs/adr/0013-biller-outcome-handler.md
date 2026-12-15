# 0013. Biller outcome handler and minimal payment persistence

- Status: Accepted
- Date: 2026-12-07
- Issue: #49 (`P2-26`)
- Modules: `apps/api/src/modules/payments`, `apps/api/src/modules/wallets`

## Context

Payments can be resolved by four different sources:

- the synchronous biller response;
- an asynchronous callback;
- a scheduled re-query;
- the daily settlement/reconciliation file.

All four must converge on the same lifecycle rules. The wallet module already
has hold, capture and release primitives, but there was no persisted payment
row, no payment repository and no central outcome handler. Without one path,
each integration could apply transitions differently, and duplicate callbacks
could capture or release a hold twice.

The brief also requires that `UNKNOWN` is never refunded automatically. A
failed payment is only refunded after the hold is released, so the durable end
state of a refusal is `REFUNDED`.

## Decision

### 1. Minimal payment persistence lives in #49

Add `payments.payment` and `payments.payment_history` now. They are the minimum
needed by the handler; the payment-creation API and the `#56` orchestrator will
reuse the same repository.

`payments.payment` stores identity, settlement metadata (`customer_id`,
`biller_id`, optional agent fields, biller reference), amounts (`amount`, `fee`,
`commission`, `total`), status, failure reason and a version.

`version` is PostgreSQL `bigint`. It is the optimistic-concurrency counter, so
it is not capped at 32 bits. The domain keeps it as a JavaScript number because
the version only grows once per lifecycle transition.

`payments.payment_history` stores one row per applied transition. Each row
contains the payment version after the transition, from/to status, trigger,
optional note and timestamp. The unique `(payment_id, payment_version)` index
makes re-inserting a loaded history idempotent.

### 2. One handler, one transaction

`BillerOutcomeHandler.applyBillerOutcome(outcome)` implements the convergence
path. `PaymentOutcomePort.handleOutcome` keeps its existing `Promise<void>`
signature and delegates to it, logging the richer result.

For a real outcome the handler opens one database transaction and performs all
of the following inside it:

1. `SELECT … FOR UPDATE` the payment row;
2. apply the lifecycle transition(s) through `Payment.apply` only;
3. update the payment row with a conditional version/status guard;
4. capture or release the hold through the wallet port, passing the same
   transaction;
5. write the audit row;
6. enqueue `payment.completed` or `payment.failed` in the outbox.

A rollback therefore removes the payment change, ledger entries, hold change,
audit row and outbox event together.

### 3. Lock order and version guard

The lock order is:

```text
payment row -> wallet rows (ascending UUID) -> hold row
```

The payment update is:

```sql
UPDATE payments.payment
SET status = $next, version = $nextVersion, ...
WHERE id = $id
  AND version = $lockedVersion
  AND status = $lockedStatus
RETURNING id
```

If no row is updated, the handler returns `REJECTED / VERSION_CONFLICT` before
any wallet side effect. In normal operation the `FOR UPDATE` lock already
serializes concurrent callbacks, so the guard is defence in depth.

### 4. Dispositions are explicit

The richer result classifies every call:

| Situation | Disposition | Reason |
|---|---|---|
| Transition applied | `APPLIED` | `COMPLETED` or `REFUNDED` |
| Duplicate success or duplicate refusal on its final state | `IGNORED` | `DUPLICATE` |
| Outcome conflicts with a different final state | `IGNORED` | `FINAL_STATE` |
| Incoming `UNKNOWN` | `IGNORED` | `STILL_PENDING` |
| Illegal transition, including durable `FAILED` | `REJECTED` | `ILLEGAL_TRANSITION` |
| Payment id not found | `REJECTED` | `NOT_FOUND` |
| Conditional update did not match | `REJECTED` | `VERSION_CONFLICT` |
| Wallet/hold rejected the settlement | `REJECTED` | `SETTLEMENT_CONFLICT` |

`handleOutcome` logs `payment.outcome.applied`, `.ignored` or `.rejected`.
Ignored outcomes never write ledger, hold, audit or outbox rows.

### 5. Incoming `UNKNOWN` is a no-op

An `UNKNOWN` outcome does not move the lifecycle. The synchronous caller decides
whether to persist `SENT_TO_BILLER -> UNKNOWN` and schedule the re-query. If the
handler receives `UNKNOWN` it returns `IGNORED / STILL_PENDING` and leaves the
payment untouched.

### 6. Failure ends in one final state

For a refusal, the handler applies `BILLER_REFUSED` (or
`BILLER_LATER_REFUSED_OR_NOT_FOUND` for `UNKNOWN`) and then `HOLD_RELEASED`
before saving. The row that becomes visible after commit is `REFUNDED`, with
every ledger entry and audit record matching that final transition.

### 7. Generic inbound callback identity boundary (`payments.biller_callback_events`)

`payments.biller_callback_events` is the generic, biller-agnostic inbound
callback deduplication boundary owned by `payments`. When
`BillerOutcomeHandler.applyBillerCallback` executes inside the outcome
transaction, it claims `(biller_code, external_reference, status)` atomically via
a unique index before committing settlement, audit, and outbox writes. Provider
adapters in `biller-integration` verify wire signatures/schemas and translate to
canonical events, while `payments` owns callback identity claiming and never
stores raw provider payloads.
`version + 2` and both history rows. The intermediate `FAILED` state is never
durable for a biller outcome handled by this port.

A `FAILED` row that already exists in the database is not a biller-outcome
transition. The handler returns `REJECTED / ILLEGAL_TRANSITION`; compensation
for that row is a separate recovery flow outside the port, because it must prove
what happened to the hold before releasing it.

### 7. Wallet primitives accept an outer transaction

`captureHold` and `releaseHold` now accept an optional opaque transaction. When
it is absent they keep their original behaviour of opening their own
transaction. When it is present they use the caller's transaction, which lets
the payment, wallet, ledger, audit and outbox writes commit atomically.

The transaction stays `unknown` at the application boundary so neither the
payments application layer nor the wallet application layer imports Drizzle.

### 8. Events carry the shared contracts

A successful completion enqueues `payment.completed` with `PaymentCompleted`.
A refusal enqueues `payment.failed` with the new additive `PaymentFailed`
contract. Both use deterministic message ids (`payment-completed:<id>`,
`payment-failed:<id>`) so the outbox unique index also protects against a
duplicate outcome racing the same payment.

## Consequences

- Every outcome source uses the same lifecycle, locking and idempotency path.
- Duplicate callbacks are harmless and leave a log line but no side effects.
- The payment row, hold, ledger, audit and outbox cannot partially commit.
- The payment row lock is always taken before wallet locks, matching the wallet
  ledger protocol.
- A durable `FAILED` row requires an explicit compensation procedure; the
  handler will not guess whether the hold is still active.
- The payment creation API and the `#56` orchestrator can use the same
  repository and table without a second persistence design.

## Alternatives considered

- **Let each integration call `Payment.apply` and the wallet adapter directly**
  — rejected: duplicate and concurrent callbacks would diverge.
- **Persist `FAILED` and let a background job release the hold** — rejected for
  #49: the brief requires the refusal to end as `REFUNDED`, and a background
  step would add a second in-flight state with no owner.
- **Release the hold before applying `HOLD_RELEASED` as separate transactions**
  — rejected: a crash between them could release money without recording why.
- **Use an integer version** — rejected: the database column is a naturally
  growing counter and PostgreSQL already provides `bigint`.
- **Add an outcome table** — rejected: the payment row and history already
  contain the authoritative lifecycle; an outcome table would duplicate state.
- **Make `handleOutcome` return the rich result** — rejected: that breaks the
  existing `PaymentOutcomePort` contract; the handler exposes
  `applyBillerOutcome` for callers such as Biller Integration that need it.
