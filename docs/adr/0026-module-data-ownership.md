# 0026. Feature modules own their data and persistence adapters

- Status: Accepted (documents the current data ownership baseline)
- Date: 2026-12-18

## Context

Several PayLink capabilities need to read related facts, but direct access to
another feature's tables would couple business behavior to its schema and
make safe transactions harder to review. Payment and wallet correctness
especially require clear ownership of writes and a single transaction path.

## Options considered

| Option | Benefits | Costs and risks |
| --- | --- | --- |
| One central schema/repository shared by all modules | Fewer adapters and simple cross-domain queries | Weak ownership; unrelated changes share migrations and callers can bypass domain rules |
| Feature module owns its tables and exposes ports/read models (chosen) | Writes and invariants stay with the owning feature; other modules depend on supported contracts | Cross-module reads need explicit ports and some use cases require coordinated transactions |
| Duplicate data into each consuming module | Local reads can be fast and autonomous | Copies can drift, require synchronization, and create unclear authority |

## Decision

Each feature owns its PostgreSQL tables, Drizzle schemas, migrations, and
write adapters. Other modules access the owning feature through its public
ports or read models; they do not import its schema. Current ownership includes:

| Owner | Data and responsibility |
| --- | --- |
| `accounts` | Account identity, status, credentials, verification, and account audit use cases |
| `wallets` | Wallets, immutable ledger transactions/entries, and holds |
| `payments` | Payment lifecycle, payment history, idempotency, and callback deduplication |
| `biller-catalog` | Biller/service catalog and catalog configuration |
| `outbox` | `messaging.outbox_messages` and processed-message records |
| `reconciliation` | Settlement files, normalized items, differences, scheduling, and review state |
| `@repo/notifications` | Notification delivery state and append-only attempt records, consumed by the worker |

The shared `audit` module owns the audit log. Cross-module foreign keys may be
defined in SQL where referential integrity requires them; that does not grant
another module permission to read or write the owning module's tables directly.
Financial outcomes that touch payment, wallet, ledger, audit, and outbox state
must use the established transaction boundary and `BillerOutcomeHandler`.

## Consequences

- A schema change is reviewed with its owning feature and its public contracts.
- Cross-module needs are visible in ports and can be tested at those
  boundaries.
- Some coordinated transactions span module adapters, so transaction handles
  and write ordering must be explicit.
- Data duplication is avoided unless a future decision defines synchronization
  and a clear source of truth.

## Related decisions

- [0005 — Separate accounts schema](./0005-separate-accounts-schema.md)
- [0012 — Accounts and wallets module split](./0012-split-accounts-and-wallets-modules.md)
- [0013 — Biller outcome handler](./0013-biller-outcome-handler.md)
- [0017 — Biller integration owns provider protocols](./0017-biller-integration-owns-provider-protocols.md)
