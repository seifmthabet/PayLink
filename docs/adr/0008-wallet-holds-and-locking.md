# 0008. Wallet holds, ledger buckets and row locking

- Status: Accepted
- Date: 2026-12-06

## Context

The current wallet balance is `SUM(ledger_entries.amount)`. There is no way to reserve money for a payment before calling a biller, no held balance, and no wallet row lock. Two concurrent payments can both read the same available balance and both proceed, which is Hard Case 4.

The ledger is append-only and every transaction must sum to zero. Any hold design must preserve both rules.

## Decision

### 1. Buckets, not mutable balance columns

Add to `wallet.ledger_entries`:

- `bucket` (`AVAILABLE` or `HELD`, default `AVAILABLE`);
- `entry_type` (`TOPUP`, `HOLD`, `HOLD_RELEASE`, `CHARGE`, `FEE_INCOME`, `COMMISSION`, `REFUND`, `ADJUSTMENT`);
- `hold_id` (nullable FK to `wallet.holds`);
- `payment_id` (nullable logical payment reference).

Balances stay derived:

```text
available = SUM(amount) WHERE bucket = 'AVAILABLE'
held      = SUM(amount) WHERE bucket = 'HELD'
total     = SUM(amount)
```

No `available_balance` or `held_balance` column is added, so the ledger remains the single source of truth.

### 2. A `wallet.holds` table

`holds` records the reservation:

- `id uuid PK`;
- `wallet_id uuid FK wallets`;
- `payment_id uuid NOT NULL UNIQUE`;
- `amount numeric(19,2) NOT NULL CHECK > 0`;
- `status` (`ACTIVE`, `CAPTURED`, `RELEASED`);
- timestamps (`created_at`, `updated_at`, `captured_at`, `released_at`);
- a status/timestamp consistency check.

Holds are mutable because their status changes; the ledger stays immutable.

### 3. Hold posts two same-wallet entries

`holdFunds(paymentId, walletId, amount)` writes one ledger transaction:

```text
wallet  -amount  AVAILABLE  HOLD
wallet  +amount  HELD       HOLD
```

The two entries sum to zero, so the existing deferred zero-sum trigger accepts them.

### 4. Lock the wallet row before reading the balance

Inside one transaction:

1. `SELECT … FROM wallet.wallets WHERE id = $1 FOR UPDATE`;
2. read the available sum;
3. reject with `INSUFFICIENT_FUNDS` if it is below the amount;
4. insert the hold and the two ledger entries;
5. write the audit row;
6. commit.

PostgreSQL’s default READ COMMITTED is kept. The row lock serializes every writer that follows the rule, so the balance read is stable until commit.

### 5. Extend the lock discipline to every balance-changing writer

`createLedgerTransaction` locks the distinct wallet ids it touches, in ascending id order, before writing. Future top-ups, captures and releases must do the same. A writer that reads a balance without the lock reopens the race.

Pure credits that do not read a balance may skip the lock; debits and hold/capture/release on the customer wallet always lock.

### 6. Idempotency

Three independent guards:

- `holds.payment_id` unique;
- `ledger_transactions.reference` unique with `hold:<paymentId>`;
- `INSERT … ON CONFLICT (payment_id) DO NOTHING` followed by a load of the existing hold.

A replay with the same amount returns the original hold and writes nothing. A different amount is `HOLD_AMOUNT_MISMATCH`.

### 7. No non-negative trigger

Do not add a global non-negative balance trigger. Existing ledger fixtures debit unfunded wallets, and the hold check is the only place that needs `available >= amount`. Such a trigger would make the current test fixtures fail without adding a guarantee the hold path already has.

## Consequences

- Concurrent holds on one wallet serialize; exactly one succeeds when only one can be funded.
- Balances remain explainable from immutable entries.
- Existing e2e tests keep passing if `getWalletBalance` returns available, which equals the old total when no holds exist.
- Every balance-changing writer must use the lock helper; code review and the concurrency tests enforce it.
- Payment persistence and the `FUNDS_HELD` transition remain outside this ADR; #56 wires them after `holdFunds` commits.

## Alternatives considered

- **Mutable `available_balance`/`held_balance` columns** — rejected: a second source of truth that can drift from the ledger.
- **SERIALIZABLE isolation** — rejected: unnecessary; the row lock is sufficient and cheaper.
- **Advisory locks** — rejected: harder to reason about and not tied to the wallet row.
- **Global non-negative trigger** — rejected: breaks existing fixtures and is not required by FR-12.
