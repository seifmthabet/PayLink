# 0011. Wallet primitives first, payment lifecycle in the orchestrator

- Status: Accepted
- Date: 2026-12-06

## Context

#34 (hold) and #35 (capture/release) sit on the payment path, but the payments module currently has only the aggregate, the transition table and the idempotency store. There is no `payment` table, no payment repository and no orchestrator.

It is tempting to make #34 write `FUNDS_HELD` and call a biller, and to make #35 write `COMPLETED`/`REFUNDED`. That would put payment persistence and biller integration into the wallet issues, duplicate the future orchestrator, and make the wallet tests depend on a state machine that has nowhere to persist.

## Decision

### 1. #34 and #35 expose wallet primitives only

- `holdFunds(paymentId, walletId, amount)` commits a hold and returns it.
- `captureHold(paymentId, billAmount, fee, commission, billerId)` settles an ACTIVE hold.
- `releaseHold(paymentId)` returns an ACTIVE hold to available.

They do not import the payments module and do not change `Payment` state.

### 2. The orchestrator owns the lifecycle

#56 (pay orchestrator) will:

1. apply `FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE` to `Payment`;
2. call `holdFunds`;
3. persist `FUNDS_HELD`;
4. apply `REQUEST_SENT_TO_BILLER` and call the biller adapter only after the hold call has resolved;
5. on confirmation, call `captureHold` and apply `BILLER_CONFIRMED`;
6. on refusal, apply `BILLER_REFUSED`, call `releaseHold`, then apply `HOLD_RELEASED`;
7. on timeout, apply `BILLER_TIMEOUT` and keep the hold.

The transition table in `payment-transition-table.ts` remains the single source of truth and does not change.

### 3. The hold-before-biller guarantee is structural

`holdFunds` returns only after its transaction commits. #34 proves this by reading the hold from a second connection immediately after the call resolves. The orchestrator must not call the biller before that return value.

### 4. Tests stay at the wallet boundary

#34/#35 test holds, balances, idempotency, locking and zero-sum without a payment table. #56 tests the state transitions and biller ordering. This keeps each issue’s failure surface small.

## Update (2026-12-07, #49)

The “no payment table” part of this decision was true for #34/#35, but #49 now
adds minimal payment persistence (`payments.payment`,
`payments.payment_history`) and the central `BillerOutcomeHandler`. The
orchestrator boundary is unchanged: #56 still owns `INITIATED`, `FUNDS_HELD` and
the dispatch to `SENT_TO_BILLER`; #49 only converges outcomes that arrive after
dispatch. See ADR 0013.

## Consequences

- #34/#35 can merge before payment persistence exists.
- The payment state machine is not duplicated or partially wired.
- The wallet module has no dependency on the payments module.
- #56 has a clear contract to implement and can reuse the existing idempotency service.
- The “hold commits before any biller call” requirement is proved at the primitive boundary and enforced by the orchestrator.

## Alternatives considered

- **Create the payment table in #34** — rejected: scope creep and a second persistence design before #56.
- **Let #34 write `FUNDS_HELD` directly** — rejected: the aggregate has no repository and the orchestrator would duplicate the transition.
- **Put biller calls inside the hold transaction** — rejected: a slow/failing external call would hold the wallet lock and violate the “no external calls inside the transaction” rule.
