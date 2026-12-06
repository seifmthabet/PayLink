# 0012. Split accounts and wallets into separate modules

- Status: Accepted
- Date: 2026-12-06
- Implemented: PR 0, 2026-12-06 (move-only)

## Context

`src/modules/accounts-wallet` currently owns four different things:

- `wallet.users`, the account identity;
- `wallet.wallets`;
- `wallet.ledger_transactions` and `wallet.ledger_entries`;
- the domain rules and the ledger use cases for all of them.

The module boundary therefore does not match the documented rule of one
PostgreSQL schema per feature module, and it does not match the ERD, which
already separates an `accounts` schema from the wallet schema.

The coupling is visible in the code: `createWalletForUser(owner)` inserts the
`wallet.users` row and the wallet row in one transaction, so the wallet module
silently owns account creation. Once registration adds a password hash,
identifier, phone, status and verification level, the wallet module would be
writing account columns it has no business knowing about.

#33 adds a real accounts module anyway. Building it inside `accounts-wallet`
would either keep an account domain inside a payment module, or mix a
module-wide move into a schema migration PR.

## Decision

### 1. Two modules, one schema each

```text
src/modules/accounts/   # accounts.account, account API, account rules
src/modules/wallets/    # wallet.wallets, holds, ledger, money rules
```

`accounts-wallet` is removed. `AccountsWalletModule` becomes `WalletsModule`.

### 2. The module name need not match the schema name

`wallets` owns the existing `wallet` schema. No schema is renamed and no
migration is needed for the split. This follows the repository precedent:
`biller-catalog` owns `catalog`, and `outbox` owns `messaging`.

### 3. Dependency direction is `accounts → wallets`

- `accounts` imports the provisioning port and `WalletsModule` from `wallets/index.js`.
- `wallets` never imports `accounts`, not even its public index. It never needs
  to: `wallet.wallets.account_id` is a plain `text` column in Drizzle, and the
  cross-schema foreign key is added in SQL.
- Every cross-module import targets `<module>/index.js`, which
  `test/architecture-boundaries.spec.ts` already enforces.
- The composition root (`AppModule`) imports both modules from their public
  index files.

### 4. The split is a move-only change before #33

PR 0 contains only:

- moving `wallet-ledger/**` and `infrastructure/wallet-ledger.schema.ts` under
  `src/modules/wallets/`;
- renaming the module class and file;
- updating `app.module.ts` and `test/wallet-ledger.e2e-spec.ts` imports;
- adding `wallets/index.ts`.

It changes no table, no repository behaviour and no domain rule. The unit and
e2e suites must stay green. #33 then rebases on it and adds `accounts`.

### 5. The account-row write moves to `accounts` in #33

`createWalletForUser(owner: WalletOwner)` becomes
`createWalletForAccount(accountId: string, tx?)`:

- the wallet adapter inserts only the wallet row;
- it no longer inserts into `wallet.users` or `accounts.account`;
- `WalletOwner` (`id`, `role`, `email`, `name`) is reduced to an account id;
  the account module owns the rest.

The accounts module opens the transaction and binds the wallet provisioning
adapter and the audit adapter to it, so account + wallet + audit still commit
atomically.

## Consequences

- Each module owns one schema and one responsibility, so the boundary test and
  the schema glob stay meaningful.
- Account work cannot accidentally change ledger behaviour, and ledger work
  cannot accidentally change account columns.
- `accounts` can grow (profiles, blocking, verification history, account
  searches) without touching the money module.
- Path churn: `app.module.ts`, `wallets/index.ts` and the wallet e2e spec must
  be updated in PR 0.
- A cross-schema foreign key still exists, so the schemas are not fully
  independent; that is intentional and is documented in ADR 0005.
- `wallets` must not gain an `accounts` import later; the boundary test only
  catches non-index imports, so review must catch the rest.

## Alternatives considered

- **Keep `accounts-wallet` and add `accounts` inside it** — rejected: keeps an
  account domain in a payment module and contradicts the requested separation.
- **Do the split as commit 1 of #33** — rejected: mixes a repo-wide move with a
  data migration and makes the migration harder to review.
- **Rename the schema `wallet` → `wallets`** — rejected: a schema rename is a
  migration with no functional benefit, and `biller-catalog`/`catalog` already
  shows that module and schema names may differ.
- **Have `wallets` import `accounts` to read the account row** — rejected:
  wrong dependency direction; the FK in SQL is sufficient.
