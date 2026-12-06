# 0005. Separate accounts schema and account-owned tables

- Status: Accepted
- Date: 2026-12-06

## Context

The current `wallet.users` table mixes account identity with the wallet and ledger schema. It holds only `id`, `role`, `email`, `name` and `created_at`, while the account domain is about to grow: registration adds an identifier, phone, password hash, verification level and account status; later issues add blocking, profiles and verification history.

Keeping all of that in `wallet` couples account reads and account operations to the ledger tables, and it makes the wallet module own rules that are not about money. The conceptual ERD already models an `accounts` schema, and the project rule is one PostgreSQL schema per feature module.

## Decision

### 1. A dedicated `accounts` module owns `accounts.account`

Create `src/modules/accounts` with the standard shape (`api`, `application`, `domain`, `infrastructure`, module, public `index.ts`). It owns the `accounts` PostgreSQL schema and the `accounts.account` table.

The wallet side of the existing `accounts-wallet` module becomes `src/modules/wallets`; see ADR 0012. The module name and the schema name need not match (`biller-catalog` owns `catalog`, `outbox` owns `messaging`), so `wallets` keeps the existing `wallet` schema without a rename.

Minimum columns for #33:

| Column | Type |
|---|---|
| `id` | `text PK` (UUID string) |
| `role` | `varchar(32) NOT NULL` with a role check |
| `name` | `text` nullable |
| `email` | `text` nullable |
| `phone` | `varchar(32)` nullable |
| `identifier` | `varchar(64)` nullable |
| `password_hash` | `text` nullable |
| `status` | `varchar(16) NOT NULL DEFAULT 'active'` |
| `verification_level` | `varchar(16) NOT NULL DEFAULT 'basic'` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` |

Partial unique indexes guard `identifier` and `phone` when present.

### 2. Wallet references the account across schemas

`wallet.wallets.user_id` is renamed to `account_id` and references `accounts.account(id)`.

The wallet Drizzle schema declares `account_id` as a plain `text` column. It does **not** import the accounts Drizzle table, because feature modules must not import another module's schema. The real foreign key is added in the reviewed migration SQL.

### 3. Registration is one unit of work across modules

The accounts module owns the transaction. `DrizzleAccountTransaction` binds:

- the account repository;
- the wallet provisioning port (`WALLET_PROVISIONING_PORT` from `wallets/index.js`);
- the audit port (`AUDIT_PORT` from `audit/index.js`).

All three use the same opaque transaction handle, so an account, its wallet and its audit row commit or roll back together. The wallet module never imports the accounts module.

`createWalletForUser` becomes `createWalletForAccount(accountId, tx?)`.

### 4. The old table is migrated, not duplicated

The #33 migration:

1. creates `accounts.account`;
2. copies `wallet.users` into it with `status = 'active'`, `verification_level = 'basic'`;
3. drops the old wallet FK;
4. renames `wallets.user_id` to `account_id`;
5. adds the new FK;
6. drops `wallet.users`.

No second source of account identity remains.

## Consequences

- Account queries, searches and future account operations are isolated from ledger tables and can grow without touching the wallet schema.
- The wallet module keeps only wallet/ledger rules; it no longer writes account rows.
- A cross-schema foreign key still exists, so the schemas are not fully independent.
- Wallet e2e fixtures must create an account before a wallet.
- The #33 migration is a data migration and must be reviewed line by line.

## Alternatives considered

- **Keep `wallet.users` and extend it** — rejected: couples account rules to the ledger and contradicts the requested separation.
- **Move the whole `wallet` schema into `accounts`** — rejected: it rewrites ledger/hold tables for no benefit and destabilizes #34/#35.
- **Duplicate the account row in both schemas** — rejected: two sources of truth and drift.
- **Use a UUID account id** — deferred; `text` keeps the existing JWT `sub` and test fixtures unchanged.
