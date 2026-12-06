# 0006. Shared append-only audit log and AuditPort

- Status: Accepted
- Date: 2026-12-06

## Context

#33 requires registration and verification to be audited. #34 and #35 require holds, captures and releases to be audited. #36 is the dedicated audit issue, but it depends on those money movements existing.

If #33 invents a wallet-local `wallet.audit_events` table now, #34/#35 will either reuse a throwaway table or create a second audit implementation. Both are wrong: FR-25 needs one durable, append-only trail that always commits with the change it describes.

## Decision

### 1. One shared audit module

Create `src/modules/audit` owning the `audit` PostgreSQL schema and `audit.audit_log`.

Minimum surface for #33:

| Column | Type |
|---|---|
| `id` | `uuid PK` |
| `actor_id` | `text` |
| `action` | `varchar(100)` |
| `entity_type` | `varchar(50)` |
| `entity_id` | `text` |
| `details` | `jsonb NOT NULL DEFAULT '{}'` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |

`entity_id` is `text` because account ids are text. The table has an append-only trigger from day one, following the ledger's `55000` pattern.

### 2. The port runs inside the caller's transaction

```text
AuditPort.record(event: AuditEvent, tx: AuditTransaction): Promise<void>
```

`AuditTransaction` is an opaque `unknown`, following the outbox port pattern. The Drizzle adapter casts it to a `DatabaseExecutor` and writes the row. If no transaction is passed, it uses the injected connection.

This guarantees:

- a failed audit rolls the business change back;
- a rolled-back change never leaves an audit row;
- no caller needs to import Drizzle into its application layer.

### 3. #33 is minimal; #36 completes the issue

#33 writes:

- `account.customer.registered`;
- `account.verification.changed`.

#34 writes `wallet.hold.succeeded`; #35 writes `wallet.hold.captured` and `wallet.hold.released`. #38 will write `wallet.topup.succeeded`.

#36 then adds:

- the 100%-coverage test over money movements;
- any typed columns it needs (`amount`, `reason`, before/after snapshots);
- the query/read surface if one is required.

No `wallet.audit_events` table is created.

## Consequences

- One audit implementation serves every module.
- Audit rows commit or roll back with their business transaction.
- #36 becomes a completion issue rather than a from-scratch implementation.
- The minimal table may need an additive migration in #36; that is cheaper than replacing a wallet-local table.
- Cross-module callers import only `audit/index.js`.

## Alternatives considered

- **`wallet.audit_events` in #33** — rejected: duplicates the future shared table and splits the trail.
- **Defer all audit to #36** — rejected: #33 fails its own Done-when.
- **Write audit after commit** — rejected: a crash between commit and audit loses the trail.
