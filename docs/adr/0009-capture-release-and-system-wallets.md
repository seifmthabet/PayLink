# 0009. Capture, release and system wallets

- Status: Accepted
- Date: 2026-12-06

## Context

#34 creates ACTIVE holds but does not settle them. #35 must:

- capture a hold on a confirmed payment;
- release a hold when the payment fails or the biller refuses;
- make replaying either operation harmless;
- keep every ledger transaction zero-sum;
- post the biller payable, the platform fee and any agent commission.

There is no payment table or orchestrator yet, and no system wallet for biller clearing or fee income.

## Decision

### 1. Hold state machine

```text
ACTIVE --capture--> CAPTURED   (final)
ACTIVE --release--> RELEASED   (final)
```

A captured hold cannot be released by #35, and a released hold cannot be captured. Support refunds of a COMPLETED payment are a separate future flow.

### 2. Capture postings

Input: `paymentId`, `billAmount`, `fee`, `commission`, `billerId`, `actorId`, and optional `agentWalletId`.

Validation:

- the hold is ACTIVE (CAPTURED replays; RELEASED conflicts);
- `billAmount > 0`, `fee >= 0`, `0 <= commission <= fee`;
- `billAmount + fee == hold.amount`;
- if `commission > 0`, `agentWalletId` is supplied and identifies an existing `AGENT` wallet.

Ledger transaction `capture:<paymentId>`:

| Wallet | Amount | Bucket | Entry type |
|---|---|---|---|
| customer | `-hold.amount` | `HELD` | `CHARGE` |
| biller clearing | `+billAmount` | `AVAILABLE` | `CHARGE` |
| platform fee | `+(fee − commission)` | `AVAILABLE` | `FEE_INCOME` |
| agent | `+commission` | `AVAILABLE` | `COMMISSION` |

Zero legs are skipped because the ledger rejects zero amounts. The transaction sums to zero.

### 3. Release postings

Ledger transaction `release:<paymentId>`:

| Wallet | Amount | Bucket | Entry type |
|---|---|---|---|
| customer | `+hold.amount` | `AVAILABLE` | `HOLD_RELEASE` |
| customer | `-hold.amount` | `HELD` | `HOLD_RELEASE` |

The customer wallet is locked, the hold row is locked, and the status becomes RELEASED with `released_at`.

### 4. Idempotency

- The hold row is locked `FOR UPDATE` before the status update.
- The transition is guarded by `UPDATE … WHERE status = 'ACTIVE' RETURNING *`.
- If no row changes, load the current hold:
  - CAPTURED + capture → replay the original result;
  - RELEASED + release → replay the original result;
  - the opposite final state → conflict.
- Unique ledger references (`capture:<paymentId>`, `release:<paymentId>`) are a second guard.
- Audit rows are written only on the first transition.

### 5. System wallets

Add `wallets.system_key` and make `wallets.account_id` nullable. Enforce exactly one owner:

```text
(account_id IS NOT NULL AND system_key IS NULL)
OR (account_id IS NULL AND system_key IS NOT NULL)
```

Create system wallets on demand inside the capture transaction:

- `biller:<billerId>` → `BILLER_CLEARING`;
- `platform:fee` → `PLATFORM_FEE`.

`ensureSystemWallet` uses `INSERT … ON CONFLICT (system_key) DO NOTHING RETURNING` followed by a select when the row already exists.

Agent commission goes to the agent’s ordinary `AGENT` wallet. A missing agent wallet is `AGENT_WALLET_NOT_FOUND`; capture does not silently create one.
The payment orchestrator supplies `agentWalletId` when the payment was initiated by an agent. With zero commission, no agent wallet is required.

### 6. Refund scope

`releaseHold` is the refund of a failed/refused payment (`HOLD_RELEASE`). Support refunds of a COMPLETED payment (FR-27) use a later `REFUND` flow with a refund request and approval. #35 does not implement that.

## Consequences

- Capture is traceable to the biller, the platform fee and the agent.
- Every settlement transaction is zero-sum and append-only.
- Platform and biller wallets exist without fake account rows.
- Fee and commission amounts come from the caller; #39–#41 own the calculation.
- A support refund of a completed payment cannot accidentally reuse the release path.

## Alternatives considered

- **One generic clearing wallet for all billers** — rejected: loses per-biller traceability.
- **Direct balance columns for biller/fee accounts** — rejected: breaks the ledger-only balance rule.
- **Release a captured hold for support refunds** — rejected: different accounting and approval flow.
- **Create system wallets in a seed migration** — rejected: couples the migration to catalog data; on-demand creation is deterministic and race-safe.
