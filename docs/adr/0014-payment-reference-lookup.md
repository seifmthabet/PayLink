# 0014. Payment lookup by reference with complete history

- Status: Accepted
- Date: 2026-12-08
- Issue: #50 (`P2-27`)
- Modules: `apps/api/src/modules/payments`, `apps/api/src/modules/wallets`,
  `apps/api/src/modules/outbox`, `apps/api/src/modules/biller-catalog`

## Context

Issue #50 asks for a lookup that returns one payment with its complete recorded
history: lifecycle transitions, ledger entries and notification records, under
customer, agent and support authorization. Before this change the payments
module had a write path (`BillerOutcomeHandler`) and persistence, but no HTTP
surface and no read model. The payment row also had no actor or metadata on its
history rows, so a returned timeline could not say who or what caused a
transition.

Three constraints shaped the design:

- payments must not read other modules' tables directly; wallet ledger and
  outbox rows belong to `wallets` and `outbox`;
- an out-of-scope payment must be indistinguishable from an unknown reference,
  otherwise the endpoint leaks the existence of other customers' payments;
- a lookup is a read: it must not take row locks that block outgoing
  transitions.

The payment-creation endpoint is issue #56. There is no `service_id` column and
no currency column on `payments.payment`, and no notification-delivery
persistence anywhere yet.

## Decision

### 1. One use case, two controllers, scope in the query

`GetPaymentByReferenceService` is framework-free and takes a
`PaymentAccessScope`:

| Scope | SQL predicate |
|---|---|
| `{ role: 'customer', accountId }` | `reference = $1 AND customer_id = $2` |
| `{ role: 'agent', agentId }` | `reference = $1 AND agent_id = $2` |
| `{ role: 'support' }` | `reference = $1` |

The scope is part of the query, never a post-fetch check, so an out-of-scope row
cannot be loaded and then forgotten. Two thin controllers share the use case:

- `GET /v1/payments/{reference}` with `@Roles(Customer, Agent)`;
- `GET /v1/support/payments/{reference}` with `@Roles(Support)`.

Support is the only cross-customer read, which matches FR-20. Support accounts
are seeded out of band; no endpoint creates them.

### 2. Not found is one answer

A missing row and a row outside the caller's scope both raise
`EntityNotFoundError('Payment not found.', 'PAYMENT_NOT_FOUND')`, mapped to the
same 404 body. There is no 403 fallback for a payment id, because a 403 would
confirm that the reference exists.

### 3. Summary and history are one snapshot

`DrizzlePaymentQueryAdapter.findByReference` reads the payment row and its
version-ordered history inside one `REPEATABLE READ`, `READ ONLY` transaction.
Without that, a transition committing between the two reads could return a
`status` that disagrees with the last history entry. Ledger entries, outbox rows
and the biller label are read afterwards through their modules' public ports and
are documented as snapshot-at-read.

`payment_history` now has:

- `actor_id varchar(100)` — the authenticated actor or system component that
  triggered the transition; `NULL` for rows written before the column;
- `metadata jsonb NOT NULL DEFAULT '{}'` — a small allowlisted context (outcome
  source, biller reference), never a raw biller payload or settlement amount.

`BillerOutcomeHandler` fills both on every transition it applies. It is still
the only write path, and the transition table is unchanged.

### 4. INITIATED comes from the payment row

`Payment` starts at `INITIATED` but writes `payment_history` only when a
transition is applied, so a brand-new payment has no history row. The query
adapter prepends a synthetic entry:

```text
fromStatus: null, toStatus: INITIATED, event: PAYMENT_CREATED,
occurredAt: payment.createdAt, actorId: null, metadata: {},
persisted: false
```

`persisted` is explicit so a client never mistakes the derived entry for a row
that an audit can point at.

### 5. Currency comes from the ledger

Currency is not stored on the payment. The detail view reports the currency of
the first ledger entry the caller is allowed to see, or `null` when that list is
empty. The payment's `amount`/`fee`/`total` remain the authority for what was
charged even when the caller's ledger scope selects no entries (for example an
agent payment whose agent wallet is unset).

### 6. `service` is present but `null`

Payments persist a `biller_id`, not a `service_id`, so a historical service
cannot be resolved reliably. The response keeps `service: null` with a stable
shape; the column is deferred to the payment-creation work in #56. Inventing a
mapping from the biller to a "current" service would be a guess.

### 7. Notifications are typed and empty

No consumer persists delivery outcomes, and outbox publication is not delivery.
The response therefore always returns `notifications: []` typed as
`NotificationView[]`, rather than omitting the field or exposing `unknown[]`.
When a delivery table exists, only the adapter changes.

### 8. Visibility is a mapper concern

`toPaymentDetail(view, scope)` is the single place that applies the matrix:

| Field | Customer | Agent | Support |
|---|---|---|---|
| `customerId` | hidden | hidden | shown |
| `commission` | hidden | shown | shown |
| `agentWalletId` | hidden | shown | shown |
| `lastPublishError` | `null` | `null` | shown |
| ledger `accountId` / `systemKey` | removed | removed | shown |
| ledger rows | own account's wallets | agent wallet only | every entry |

An agent payment without an `agentWalletId` skips the ledger query instead of
reading rows it would only drop. Ledger scoping follows the wallet, not the
agent id: an agent can hold commission in a wallet whose `account_id` differs
from the payment's `agent_id`.

### 9. Support-read auditing is deferred

The support read is not written to `audit.audit_log` in this issue. A read audit
needs a defined retention and read-reason policy; adding a write to every
support lookup without that policy would inflate the audit table. The gap is
recorded here and stays open for the audit issue.

## Consequences

- Customers and agents see their own payments with a coherent lifecycle;
  support sees the full record; everything else is a uniform 404.
- The read path takes no locks and cannot delay a biller outcome.
- History now carries provenance (`actor_id`, `metadata`) for new transitions;
  older rows are honestly `NULL` / `{}`.
- `PaymentDetailView` is the contract the creation endpoint in #56 can extend
  with `service_id` without changing the lookup routes.
- The `payload ->> 'paymentId'` expression index exists for payment events only;
  a contract test should fail if an event type stops carrying `paymentId`.
- Support lookups are not audited yet.

## Alternatives considered

- **Filter in the controller after loading by reference** — rejected: it makes
  the default path load out-of-scope data and depends on every future caller
  remembering the check.
- **Return 403 for an out-of-scope payment** — rejected: it confirms the
  reference exists.
- **Read ledger and outbox tables from the payments adapter** — rejected: it
  crosses module schema ownership and bypasses the ports the architecture tests
  enforce.
- **Reuse the aspirational `Payment` OpenAPI schema** — rejected: it advertises
  `billAmount`/`serviceFee`/`totalAmount` and a `currency` the row does not
  store. A dedicated `PaymentDetail` schema describes what the endpoint actually
  returns, and the older `Payment` money names are aligned to the persisted
  `amount`/`fee`/`commission`/`total`.
- **Write a synthetic history row on creation** — rejected: it would require a
  migration backfill for a value that is already derivable from `created_at`.
- **Store the currency on the payment row** — rejected: the ledger owns
  currency, and a second copy could disagree.
- **Audit every support read now** — rejected until retention and read-reason
  policy is defined; tracked as a known gap.
