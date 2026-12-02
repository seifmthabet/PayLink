# ADR 0002 — Payment lifecycle and transition table

- **Status:** Accepted
- **Date:** 2026-12-02
- **Module:** `apps/api/src/modules/payments/domain`

## Context

Every payment must be in exactly one state and may only move along the
lifecycle in brief section 2.5. The hard rule is that an `UNKNOWN` payment is
never refunded automatically: the system must first be sure the biller did not
receive the payment. `COMPLETED`, `REJECTED`, and `REFUNDED` are final.

The state diagram in `docs/design/payment-state-diagram.mmd` already encodes
the same graph. The implementation needs one authoritative table so the
aggregate, tests, and documentation cannot drift apart.

## Decision

### 1. One table, exactly nine transitions

`PAYMENT_TRANSITIONS` is the single source of truth:

| From | Trigger | To |
|---|---|---|
| `INITIATED` | `FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE` | `FUNDS_HELD` |
| `INITIATED` | `FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT` | `REJECTED` |
| `FUNDS_HELD` | `REQUEST_SENT_TO_BILLER` | `SENT_TO_BILLER` |
| `SENT_TO_BILLER` | `BILLER_CONFIRMED` | `COMPLETED` |
| `SENT_TO_BILLER` | `BILLER_REFUSED` | `FAILED` |
| `SENT_TO_BILLER` | `BILLER_TIMEOUT` | `UNKNOWN` |
| `UNKNOWN` | `BILLER_LATER_CONFIRMED` | `COMPLETED` |
| `UNKNOWN` | `BILLER_LATER_REFUSED_OR_NOT_FOUND` | `FAILED` |
| `FAILED` | `HOLD_RELEASED` | `REFUNDED` |

The trigger names mirror the brief rows one-to-one. Combined conditions keep
their reason in the optional history `note` rather than adding extra
transitions.

### 2. Unknown never reaches Refunded directly

`UNKNOWN` has no `HOLD_RELEASED` entry. An uncertain payment must resolve to
`FAILED` first, and only then may the hold be released. The matrix test checks
every state × trigger combination, including this one.

### 3. Refusal is a result, not an exception

`Payment.apply` returns a discriminated result:

- `applied: true` with the history entry;
- `applied: false` with `FINAL_STATE` for final states or
  `ILLEGAL_TRANSITION` for any other disallowed pair.

Late callbacks, retries, and duplicate events are expected operational cases.
Returning a result lets the application log or ignore them while the aggregate
leaves state, version, timestamps, and history unchanged. Throwing would force
every caller to translate normal domain outcomes into control flow.

### 4. History is written only on success

Each successful transition appends one `PaymentHistoryEntry` containing:

- `paymentId`
- `fromStatus`
- `toStatus`
- `trigger`
- optional `note`
- `occurredAt` from the injected `Clock`

The aggregate also increments `version` and updates `updatedAt`. Refused
transitions write nothing. Persistence to the `payment_history` table is a
separate repository task; this ADR covers the domain representation.

### 5. Final states

`COMPLETED`, `REJECTED`, and `REFUNDED` have empty transition maps. Every
trigger is refused with `FINAL_STATE`, so a released hold cannot be released
twice and a completed payment cannot be refunded by a lifecycle event.

## Consequences

- The aggregate is table-driven; adding a state requires updating the shared
  `PaymentStatus` contract and the table, which the compiler enforces.
- The independent matrix test compares the implementation against a literal
  copy of brief section 2.5, so the table cannot silently validate itself.
- Wallet/hold side effects are not performed by the aggregate. The application
  service must release the hold before applying `HOLD_RELEASED` and persist the
  history entry.
- Per-state GoF classes can wrap the same table later if required; behavior
  stays identical.

## Alternatives considered

- **Throw on illegal transitions:** rejected because duplicate callbacks and
  late events are normal, not exceptional.
- **Direct `UNKNOWN → REFUNDED`:** rejected by the brief and by the money-safety
  rule.
- **Per-state classes now:** deferred; the table is the behavior source of
  truth and is easier to exhaustively test.
