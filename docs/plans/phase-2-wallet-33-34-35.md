# Phase 2 wallet plan — #33 → #34 → #35

Status: **PR 0 merged**; **#33 implemented** (accounts schema, minimal audit, temporary limits, registration/login/`me`, admin verification); **#34 implemented** (available/held buckets, idempotent holds, wallet-row locking and transactional audit); **#35 remains plan-only** (capture/release and system wallets).
Order: **PR 0, then #33, then #34, then #35**. Each issue rebases on the previous one.

This document replaces the earlier #34-first plan. The money invariants do not change:

- ledger entries and transactions stay append-only;
- every ledger transaction sums to exactly zero;
- the payment state machine in `payment-transition-table.ts` does not change;
- holds, captures and releases are proved against real PostgreSQL, never a mocked database;
- no financial behaviour changes silently, and no existing architecture is bypassed.

Decisions confirmed for this plan:

1. **Accounts live in their own `accounts` schema/module.**
2. **The audit module is created in #33 with the bare minimum; #36 completes it.**
3. **Limits are a temporary typed-config adapter with an explicit TODO until #37.**
4. **Registration, login, bearer authentication and `GET /v1/auth/me` use `@nestjs/authentication`.**
5. **`wallet_type`/`currency` land in #33; system-wallet support lands in #35.**
6. **Capture posts biller clearing, platform fee and agent commission.**
7. **#35 releases failed holds only; support refunds of completed payments are later.**
8. **#34/#35 expose wallet primitives; #56 wires the payment lifecycle.**
9. **`accounts-wallet` is split into two modules: `accounts` and `wallets`.** Each module owns one schema and one responsibility; the split is a preparatory, move-only refactor that lands before #33.

---

## 1. Why the order changes the design

```mermaid
flowchart LR
    P0["PR 0 split accounts-wallet → accounts + wallets"] --> I33["#33 accounts, wallet, verification"]
    I31["#31 auth (closed)"] --> I33
    I32["#32 ledger schema (closed)"] --> P0
    I32 --> I34["#34 hold + wallet row lock"]
    I33 --> I34
    I34 --> I35["#35 capture / release / refund"]
    I34 --> I56["#56 pay orchestrator"]
    I35 --> I56

    I36["#36 audit completion"] -. "minimal audit lands in #33" .-> I33
    I37["#37 settings"] -. "temporary limits in #33" .-> I33
    I36 -. "reused by #34/#35" .-> I34
    I37 -. "reused by #43/#56" .-> I56
```

The important consequence: **#33 is not just a registration endpoint.** Its Done-when already requires audit and limits. If #33 is built without those foundations, either #33 fails its own Done-when, or #34 gets a throwaway `wallet.audit_events` table that #36 later replaces.

So #33 is split into a small foundation slice plus the account journey. #34 then only adds the hold primitive and the wallet lock; #35 consumes #34's ACTIVE holds.

Before any of that, **PR 0** resolves the module ownership problem: `accounts-wallet` becomes `wallets`, and #33 adds `accounts` next to it. Building #33 on top of `accounts-wallet` would mean either naming the new account module after a payment domain it does not own, or splitting the module in the middle of a schema migration. The split is mechanical, so it goes first.

### What #33 must not absorb

- No ledger buckets, no `holds`, no `SELECT … FOR UPDATE`.
- No change to ledger balance semantics.
- No payment persistence or payment orchestration.
- No fee or commission calculation.
- No top-up / wallet-view endpoints (those are #38).
- No audit query API or full money-movement coverage (that is #36).
- No runtime-editable settings (that is #37).

### What #34 must not absorb

- No registration, verification, account status or daily-limit rules.
- No capture, release or refund (those are #35).
- No payment table, payment repository or biller call (those are #56).
- No fee calculation.

### What #35 must not absorb

- No fee strategy calculation (those are #39–#41); it accepts exact amounts.
- No support-initiated refund of a COMPLETED payment (FR-27); that is a later refund flow.
- No payment orchestration (that is #56).
- No reconciliation.

---

## 2. Current baseline (verified in the repository)

| Area | Current state |
|---|---|
| Module layout | one `src/modules/accounts-wallet` module owning `wallet.users`, wallets and the ledger; there is no `accounts` or `wallets` module |
| `wallet.users` | `id text PK`, `role`, `email`, `name`, `created_at`; no phone, identifier, password, status or verification level |
| `wallet.wallets` | `id uuid`, `user_id text UNIQUE FK wallet.users`, `created_at`; no type, currency or balance columns |
| `wallet.ledger_transactions` | `id`, `reference varchar(200) UNIQUE`, `description`, `created_at`; append-only trigger; deferred zero-sum constraint |
| `wallet.ledger_entries` | `id`, `ledger_transaction_id`, `wallet_id`, `amount numeric(19,2)` non-zero, `created_at`; append-only trigger |
| Repository | `createWalletForUser`, `createLedgerTransaction` (no wallet lock), `getWalletBalance` = `SUM(amount)` |
| Service | thin validation/delegation only |
| API | no registration, login, wallet or verification controller |
| Auth | JWT verification only (`JwtAuthProvider`); `AuthenticationModule` provides `TokenService`, `PasswordHasher`, `@CurrentUser()`, `@Public()` |
| Payments | aggregate + transition table + idempotency service/store; **no payment table, repository, biller adapter or orchestrator** |
| Audit | only `catalog.audit_events`; no shared audit module |
| Settings | no settings module or runtime configuration table |
| Tests | unit tests in CI; real-PostgreSQL e2e tests are not run by CI |

---

## 3. Decisions frozen for this sequence

### D0. Split `accounts-wallet` into `accounts` and `wallets` — **accepted, implemented in PR 0**

> **Status:** PR 0 landed on 2026-12-06. `src/modules/wallets` now owns the wallet schema, `WalletsModule` replaces `AccountsWalletModule`, and `app.module.ts` plus `test/wallet-ledger.e2e-spec.ts` import the new paths. Unit tests (30 files, 264 tests), the architecture-boundary test, lint, build and the wallet-ledger e2e suite (9 tests) all pass. No migration was produced.

The current `src/modules/accounts-wallet` module owns `wallet.users`, the wallet tables, the ledger and the domain rules for all of them. That mixes an account responsibility with a money responsibility, and it makes `accounts` unable to grow without the ledger.

Split it into two feature modules:

```text
src/modules/accounts/       # owns the accounts schema, account API and account rules
src/modules/wallets/        # owns the wallet schema, wallets, holds and ledger
```

Rules:

- **One module, one schema, one responsibility.** `accounts` owns `accounts.account`; `wallets` owns `wallet.wallets`, `wallet.ledger_transactions`, `wallet.ledger_entries` and later `wallet.holds`.
- **The module name does not have to equal the schema name.** `biller-catalog` already owns `catalog` and `outbox` owns `messaging`, so `wallets` owning the existing `wallet` schema needs no schema rename and no extra migration.
- **Dependency direction is `accounts → wallets`.** `accounts` imports the wallet provisioning port from `wallets/index.js`; `wallets` never imports `accounts`. The cross-schema FK lives only in SQL, so the wallet module never needs the accounts Drizzle table.
- **Each module has its own public index.** `wallets/index.ts` re-exports `WalletsModule`, the provisioning port token and its types. Every cross-module import targets an `index.js`, which is what `test/architecture-boundaries.spec.ts` already enforces.
- **The split is a move-only refactor.** In this step `wallet.users` stays where it is and the wallet repository still creates it; only paths, class names and module wiring change. #33 then adds `accounts` and removes the `users` writes.

Why:

- matches the documented hexagonal rule “one schema per feature module” literally;
- an account change no longer touches ledger code, and a ledger change no longer touches account code;
- `accounts` can add profiles, blocking, verification history and account-scoped queries without widening the money module;
- both modules stay small enough for the boundary test to keep them honest.

Trade-offs:

- it adds one preparatory PR before #33;
- every existing import of `accounts-wallet/*` moves to `wallets/*`, including `app.module.ts` and the wallet e2e spec;
- `WalletOwner` loses its `role`/`email`/`name` fields because the wallet no longer creates account rows — wallet provisioning takes an `accountId` only. This is a real behaviour change and belongs in #33, not in the move.

### D1. Accounts own a separate `accounts` schema — **accepted**

Create `src/modules/accounts`, owning:

```text
accounts.account
```

The wallet schema keeps `wallet.wallets`, `wallet.ledger_transactions`, `wallet.ledger_entries` and later `wallet.holds`. `wallet.wallets` gets a cross-schema foreign key:

```text
wallet.wallets.account_id -> accounts.account.id
```

Implementation rules:

- `accounts.account` is the only account identity source. `wallet.users` is migrated into it and dropped in the #33 migration.
- The wallet Drizzle schema declares `account_id` as a plain `text` column, **not** a cross-module Drizzle reference. The real FK is added in the reviewed migration SQL. This respects the rule that a module never imports another module's Drizzle schema.
- Registration is one database transaction spanning accounts, wallet and audit. The accounts module owns the transaction; it calls the wallet provisioning port and the audit port with the same opaque transaction handle.
- The wallet module never imports the accounts module. `wallets` exposes `WALLET_PROVISIONING_PORT` from its public `index.ts`; `accounts` consumes it (see D0).
- Rename `wallet.wallets.user_id` to `account_id` and `createWalletForUser` to `createWalletForAccount`. Keep the account id type `text`; values are UUID strings.
- Wallet provisioning stops creating the account row. Today `createWalletForUser` inserts into `wallet.users`; after #33 it only inserts the wallet and relies on the existing `accounts.account` row inside the caller's transaction.

Why:

- account queries, searches and future account-scoped operations stay isolated from ledger tables;
- the accounts schema can grow (`account_block`, verification history, profiles) without touching the wallet schema;
- the conceptual ERD already models an `accounts` schema.

Trade-offs:

- a cross-schema FK still exists, so the two schemas are not fully independent;
- the #33 migration must copy/drop `wallet.users` and swap the FK;
- wallet e2e fixtures must create an account before a wallet.

### D2. Shared audit module — **accepted, minimal in #33**

Create `src/modules/audit` with the smallest useful surface:

```text
audit.audit_log:
  id uuid PK
  actor_id text
  action varchar(100)
  entity_type varchar(50)
  entity_id text
  details jsonb NOT NULL DEFAULT '{}'
  created_at timestamptz NOT NULL DEFAULT now()
```

- Append-only trigger from day one.
- `AuditPort.record(event, tx)` writes inside the caller's transaction.
- #33 writes `account.customer.registered` and `account.verification.changed`.
- #34 writes `wallet.hold.succeeded`; #35 writes `wallet.hold.captured` and `wallet.hold.released`.
- #36 completes the money-movement coverage test, adds any typed columns it needs (`amount`, `reason`, before/after snapshots) and any query surface.

No `wallet.audit_events` table. No second audit implementation.

### D3. Limits — **temporary typed config until #37**

Create `src/modules/settings` with a `LimitsProvider` port and a clearly marked temporary adapter:

```text
src/modules/settings/infrastructure/temporary-config-limits.provider.ts
```

The adapter header must say:

```text
/**
 * TEMPORARY (#37): limits are read from typed config until the
 * runtime-editable settings module lands. Replace this adapter with the
 * DB-backed implementation, delete the config keys, and keep the
 * LimitsProvider contract unchanged. Do not add new business rules here.
 */
```

- #33 reads and exposes limits; it does **not** enforce them.
- Enforcement belongs to #43/#16 and #56.
- Values live in one `src/config/limits.config.ts`, with environment overrides.
- #37 replaces the adapter with DB-backed runtime settings and adds the admin endpoint.

### D4. Registration and login — **full lifecycle with the auth library**

Use `@nestjs/authentication` providers already wired in `AppModule`:

- `PasswordHasher` for scrypt hashing/verification;
- `TokenService` for access tokens (`refreshToken: false` in this app);
- `@Public()` on register/login, `@CurrentUser()` on authenticated routes.

Scope:

- `POST /v1/auth/register` — create account + wallet + audit, return `AuthResponse` with a token.
- `POST /v1/auth/login` — verify identifier/password/status, return `AuthResponse`.
- `GET /v1/auth/me` — return the current account and its limits, proving the bearer token path.
- Refresh tokens, logout and session storage stay out of scope because the app config disables refresh tokens. Enable them only if the product explicitly needs it.

### D5. Wallet type / system wallets — **type + currency in #33, system key in #35**

- #33 adds `wallets.wallet_type` (`CUSTOMER`, `AGENT`, `PLATFORM_FEE`, `BILLER_CLEARING`) and `wallets.currency` (`EGP`).
- #35 adds `wallets.system_key` and makes `wallets.account_id` nullable, so platform/biller wallets can exist without an account.

### D6. Capture destinations — **accepted**

- bill amount → biller clearing wallet (`system_key = 'biller:<billerId>'`);
- platform fee income → one platform fee wallet (`system_key = 'platform:fee'`);
- agent commission → the agent’s normal wallet.

Commission is paid out of the fee: platform fee income = `fee − commission`. All legs sum to zero.

### D7. Refund semantics — **accepted**

`releaseHold` is the refund of a held payment that failed or was refused (`HOLD_RELEASE`). Support refunds of a COMPLETED payment (FR-27, `REFUND`) are out of scope for #35.

### D8. Payment lifecycle — **accepted**

There is no payment persistence today. #34/#35 prove the wallet operations and their idempotency. `INITIATED → FUNDS_HELD → SENT_TO_BILLER → COMPLETED/FAILED → REFUNDED` is wired by #56 when a payment repository/orchestrator exists.

---

## 4. Phase 1 — #33 Accounts, wallet, verification and auth

### 4.1 Done-when mapping

| Issue requirement | Delivered by |
|---|---|
| Registration creates a Basic user | `POST /v1/auth/register`, `accounts.account` row with `verification_level = 'basic'` |
| Registration creates a wallet | same transaction, `wallet.wallets` with `wallet_type = 'CUSTOMER'`, `currency = 'EGP'` |
| Admin upgrades to Verified | `POST /v1/admin/users/{id}/verification` |
| Limits read from settings | temporary `LimitsProvider` backed by typed config |
| Actions audited | shared `AuditPort` rows for registration and verification |

### 4.2 Schema changes

New `accounts.account`:

| Column | Type | Notes |
|---|---|---|
| `id` | `text PK` | UUID string; matches the JWT `sub` |
| `role` | `varchar(32) NOT NULL` | check `('customer','agent','support','admin')` |
| `name` | `text` | nullable for migrated rows; registration requires it |
| `email` | `text` | nullable for migrated rows; registration requires it |
| `phone` | `varchar(32)` | nullable; partial unique when present |
| `identifier` | `varchar(64)` | nullable; partial unique when present |
| `password_hash` | `text` | nullable for migrated/internal rows |
| `status` | `varchar(16) NOT NULL DEFAULT 'active'` | check `('active','blocked')` |
| `verification_level` | `varchar(16) NOT NULL DEFAULT 'basic'` | check `('basic','verified')` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |

Indexes:

- `accounts_identifier_uq` unique partial on `identifier WHERE identifier IS NOT NULL`;
- `accounts_phone_uq` unique partial on `phone WHERE phone IS NOT NULL`;
- index on `(role, status)`;
- index on `verification_level`.

`wallet.wallets` changes:

| Change | Notes |
|---|---|
| `user_id` → `account_id text NOT NULL` | rename; unique |
| FK `wallets_account_id_fkey` → `accounts.account(id)` | added in reviewed SQL |
| `wallet_type varchar(20) NOT NULL DEFAULT 'CUSTOMER'` | check `('CUSTOMER','AGENT','PLATFORM_FEE','BILLER_CLEARING')` |
| `currency char(3) NOT NULL DEFAULT 'EGP'` | |

Do not add balance columns, buckets or holds here.

New `audit.audit_log` — exactly the minimal columns in D2. Add an append-only trigger.

### 4.3 Files

```text
src/modules/accounts/
  accounts.module.ts
  index.ts
  api/registration.controller.ts
  api/login.controller.ts
  api/verification.controller.ts
  api/account.schemas.ts
  application/register-customer.service.ts
  application/login.service.ts
  application/verify-customer.service.ts
  application/account.repository.port.ts
  application/account-transaction.port.ts
  application/password-hasher.port.ts
  application/token-issuer.port.ts
  domain/account.ts
  domain/verification-level.ts
  domain/account-status.ts
  infrastructure/accounts.schema.ts
  infrastructure/drizzle-account.repository.ts
  infrastructure/drizzle-account-transaction.ts
  infrastructure/scrypt-password-hasher.adapter.ts
  infrastructure/jwt-token-issuer.adapter.ts

src/modules/audit/
  audit.module.ts
  index.ts
  application/audit.port.ts
  infrastructure/audit.schema.ts
  infrastructure/drizzle-audit.adapter.ts

src/modules/settings/
  settings.module.ts
  index.ts
  application/limits.port.ts
  infrastructure/temporary-config-limits.provider.ts

src/config/limits.config.ts

src/modules/wallets/                                                  # renamed from accounts-wallet in PR 0
  wallets.module.ts                                                 # was accounts-wallet.module.ts
  index.ts                                                          # export WalletsModule + provisioning token/types
  wallet-ledger/domain/…                                            # PR 0 move, unchanged
  wallet-ledger/application/wallet-provisioning.port.ts             # new in #33
  wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.ts   # provisioning + account_id
  wallet-ledger/wallet-ledger.module.ts                              # expose provisioning
  infrastructure/wallet-ledger.schema.ts                             # account_id, wallet_type, currency

src/app.module.ts                                                    # add AccountsModule, AuditModule, SettingsModule; swap AccountsWalletModule for WalletsModule
```

Layer rules:

- `accounts/api` owns Zod schemas and HTTP mapping.
- `accounts/application` owns use cases and ports; no NestJS, Drizzle or `infrastructure/`.
- `accounts/domain` owns account rules; no framework imports.
- `accounts/infrastructure` owns Drizzle, the password adapter, the token adapter and the cross-module transaction wiring.
- `wallets` owns every wallet/ledger rule and never imports `accounts`.
- `api` and `application` never import another module's internals; cross-module imports target `audit/index.js` and `wallets/index.js`.

### 4.4 Registration unit of work

The accounts module owns the transaction and composes three operations:

```text
RegisterCustomerService.register(input)

1. Validate the body (Zod at the controller; domain rules in the service).
2. passwordHasher.hash(password).
3. accountTransaction.run(async ({ accounts, walletProvisioning, audit }) => {
     a. accounts.insert({
          id: randomUUID(),
          role: 'customer',
          name, email, phone, identifier,
          passwordHash,
          status: 'active',
          verificationLevel: 'basic'
        });
     b. walletProvisioning.createWalletForAccount(account.id, tx);
     c. audit.record({
          action: 'account.customer.registered',
          entityType: 'account',
          entityId: account.id,
          actorId: account.id,
          details: { walletId, verificationLevel: 'basic' }
        }, tx);
     return account;
   });
4. tokenIssuer.issue(account) after commit.
5. Respond 201 AuthResponse { accessToken, tokenType: 'Bearer', expiresIn, user }.
```

`DrizzleAccountTransaction` opens one PostgreSQL transaction and binds:

- `DrizzleAccountRepository(tx)`;
- the wallet provisioning adapter with the same `tx`;
- `DrizzleAuditAdapter` with the same `tx`.

`WALLET_PROVISIONING_PORT`:

```text
createWalletForAccount(accountId: string, tx?: WalletProvisioningTransaction): Promise<WalletView>
```

`WalletProvisioningTransaction` is an opaque `unknown`, following the outbox port pattern. The wallet adapter casts it to the Drizzle transaction executor internally.

Duplicate handling relies on unique constraints, never a pre-check-then-insert race:

- `accounts_identifier_uq` → 409 `ACCOUNT_IDENTIFIER_TAKEN`;
- `accounts_phone_uq` → 409 `ACCOUNT_PHONE_TAKEN`.

### 4.5 Login and current-account flow

```text
POST /v1/auth/login            @Public()
body: { identifier, password }

1. Load the account by identifier.
2. passwordHasher.verify(password, account?.passwordHash).
   - use the library's undefined-user dummy hash when the account is absent;
   - always return 401 INVALID_CREDENTIALS on failure.
3. If account.status = 'blocked' -> 403 ACCOUNT_BLOCKED.
4. tokenIssuer.issue(account).
5. Respond 200 AuthResponse { accessToken, tokenType: 'Bearer', expiresIn, user }.
```

```text
GET /v1/auth/me                authenticated

1. @CurrentUser() gives the verified principal.
2. Load the account by id.
3. limitsProvider.getLimits(account.verificationLevel).
4. Respond { user, limits }.
```

`GET /v1/auth/me` is the read path that proves the temporary limits provider is wired and that the bearer token resolves to a live account. Update OpenAPI for it.

### 4.6 Admin verification flow

```text
POST /v1/admin/users/{id}/verification      @Roles(Role.Admin)
body: { level: 'basic' | 'verified' }

1. One transaction:
   a. SELECT the account FOR UPDATE; 404 if absent.
   b. If role != 'customer' -> 422 ONLY_CUSTOMERS_HAVE_VERIFICATION.
   c. If level == current level -> return the account, write no audit row.
   d. UPDATE verification_level; audit.record({
        action: 'account.verification.changed',
        entityType: 'account',
        entityId,
        actorId: adminId,
        details: { before: old, after: new }
      }, tx)
2. Respond 200 User.
```

The row lock makes the before/after snapshot and the audit row consistent under concurrent admin requests.

### 4.7 Error codes and status codes

| Case | Status | Code |
|---|---|---|
| Duplicate identifier | 409 | `ACCOUNT_IDENTIFIER_TAKEN` |
| Duplicate phone | 409 | `ACCOUNT_PHONE_TAKEN` |
| Unknown account on verification | 404 | `ACCOUNT_NOT_FOUND` |
| Verification of a non-customer | 422 | `ONLY_CUSTOMERS_HAVE_VERIFICATION` |
| Invalid body | 400 | Zod validation |
| Wrong login credentials | 401 | `INVALID_CREDENTIALS` |
| Blocked login | 403 | `ACCOUNT_BLOCKED` |

### 4.8 Tests (TDD order)

Real PostgreSQL:

1. register creates `accounts.account` + `wallet.wallets` atomically, level `basic`, status `active`, one audit row, no plaintext password.
2. the wallet points at the account through `account_id`.
3. duplicate identifier returns 409 and creates no second account, wallet or audit row.
4. duplicate phone returns 409.
5. invalid body returns 400.
6. login returns a token; wrong password 401; unknown identifier 401; blocked account 403.
7. `GET /v1/auth/me` returns the account and limits; an invalid/expired token is rejected.
8. admin upgrades `basic → verified`; response and audit before/after are correct.
9. same-level change is a 200 no-op with no audit row.
10. non-admin gets 403; anonymous gets 401; unknown user gets 404.
11. a forced audit failure rolls back the account, wallet and audit insert.
12. existing wallet-ledger e2e tests still pass after the account fixture update.

Unit:

- registration/login/verification Zod schemas;
- password-hasher adapter;
- token-issuer adapter claims;
- limits provider mapping and the temporary adapter's TODO marker;
- account view mapping omits `password_hash`;
- verification-level and account-status value objects.

### 4.9 Migration steps

The #33 migration is a reviewed data migration, not a pure generated diff:

1. Create the `accounts` schema and `accounts.account`.
2. `INSERT INTO accounts.account (...)` from `wallet.users`, defaulting `status = 'active'` and `verification_level = 'basic'`.
3. Drop the old `wallet.wallets_user_id_users_id_fkey`.
4. Rename `wallet.wallets.user_id` to `account_id`.
5. Add `wallets_account_id_fkey` referencing `accounts.account(id)`.
6. Rename `wallets_user_id_uq` to `wallets_account_id_uq`.
7. Drop `wallet.users`.
8. Add `wallet_type` and `currency` to `wallet.wallets`.
9. Create the `audit` schema, `audit.audit_log` and its append-only trigger.
10. Run `pnpm --filter api db:generate`, review the SQL, and keep the data migration explicit. This is a new migration; do not edit an applied one.
11. Run the accounts and wallet e2e suites against the migrated database.

If the team wants zero migration risk, the alternative is a pre-#33 migration that only creates `accounts.account` and copies rows, then #33 drops `wallet.users`. The plan keeps it in one #33 migration because no production data exists.

### 4.10 Out of scope for #33

- Holds, buckets, row locks, balance changes.
- Fee/commission calculation.
- Top-up and wallet-view endpoints (#38).
- Audit query API and full money-movement coverage (#36).
- Runtime-editable settings (#37).
- Refresh tokens, logout and session storage.
- Email/SMS verification flows; #33 validates formats and stores the values.

### 4.11 Definition of done for #33

- Failing test commit exists before the feature code.
- Registration, login, `/me`, verification, audit, limits and duplicate handling pass on real PostgreSQL.
- Controllers use `@Public()` or the appropriate authenticated/role guard; no route is unguarded.
- OpenAPI is updated for `/v1/auth/register`, `/v1/auth/login`, `/v1/auth/me`, `/v1/admin/users/{id}/verification`.
- The architecture-boundary test passes with the new `accounts`, `audit` and `settings` modules.
- PR 0 has landed: `accounts-wallet` no longer exists, `wallets` owns the wallet schema, and `wallets` does not import `accounts`.
- ADRs 0005, 0006, 0007, 0010 and 0012 are added.
- Prompt-log entry added.
- No ledger/hold/bucket changes are present.

---

## 5. Phase 2 — #34 Hold funds with a wallet row lock

### 5.1 What #33 gives #34

- `accounts.account` is the account source; `wallet.wallets.account_id` points at it.
- `wallet.wallets` already has `wallet_type` and `currency`; #34 does not add balance columns.
- `AuditPort` already exists; #34 uses it inside the hold transaction.
- `LimitsProvider` exists, but **#34 does not enforce limits**; it only checks available funds.
- Registration creates zero-balance wallets; concurrency tests still seed balances directly through the ledger for determinism.

### 5.2 Schema changes

`wallet.ledger_entries` — add:

| Column | Type | Notes |
|---|---|---|
| `bucket` | `varchar(16) NOT NULL DEFAULT 'AVAILABLE'` | check `('AVAILABLE','HELD')` |
| `entry_type` | `varchar(32) NOT NULL DEFAULT 'ADJUSTMENT'` | check `('TOPUP','HOLD','HOLD_RELEASE','CHARGE','FEE_INCOME','COMMISSION','REFUND','ADJUSTMENT')` |
| `hold_id` | `uuid` nullable | FK `wallet.holds(id)` |
| `payment_id` | `uuid` nullable | logical payment reference, no FK yet |

Use column defaults for existing rows. **Do not backfill with `UPDATE`**: the append-only trigger rejects updates. `ALTER TABLE … ADD COLUMN … DEFAULT` is metadata-only in PostgreSQL and does not fire row triggers.

Add an index on `(wallet_id, bucket)` and on `payment_id`.

New `wallet.holds`:

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | |
| `wallet_id` | `uuid NOT NULL FK wallets` | |
| `payment_id` | `uuid NOT NULL` | unique; idempotency anchor |
| `amount` | `numeric(19,2) NOT NULL` | check `> 0`; this is the held total |
| `status` | `varchar(16) NOT NULL DEFAULT 'ACTIVE'` | check `('ACTIVE','CAPTURED','RELEASED')` |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz NOT NULL DEFAULT now()` | |
| `captured_at` | `timestamptz` | nullable |
| `released_at` | `timestamptz` | nullable |

Constraints:

- unique index on `payment_id`;
- index on `(wallet_id, status)`;
- status/timestamp consistency check:

```text
(status = 'ACTIVE'   AND captured_at IS NULL     AND released_at IS NULL)
OR (status = 'CAPTURED' AND captured_at IS NOT NULL AND released_at IS NULL)
OR (status = 'RELEASED' AND released_at IS NOT NULL AND captured_at IS NULL)
```

No immutability trigger on `holds`: the status must change. The ledger remains immutable.

### 5.3 Lock protocol

Keep PostgreSQL’s default READ COMMITTED. The row lock, not the isolation level, is the concurrency control.

Rules:

1. Any operation that reads a wallet balance before writing must lock the wallet row first with `SELECT … FROM wallet.wallets WHERE id = $1 FOR UPDATE`.
2. Multi-wallet operations lock distinct wallet ids in ascending order to avoid deadlocks.
3. The lock is held until commit, so the balance read is stable against every writer that follows the rule.
4. Pure credits that do not read a balance (for example a capture crediting the biller clearing wallet) may skip the lock. Debits and hold/capture/release on the customer wallet always lock.
5. Every balance-changing writer in the codebase must follow this rule; a future top-up (#38) or capture (#35) that bypasses it reopens the race.

`createLedgerTransaction` must be updated to lock the distinct wallet ids it touches, so existing generic ledger writes serialize with holds. `holdFunds`, `captureHold` and `releaseHold` use the same helper.

### 5.4 Hold flow

```text
holdFunds({ paymentId, walletId, amount, actorId })

1. Open one database transaction.
2. SELECT wallet row FOR UPDATE. 404 WALLET_NOT_FOUND if absent.
3. SELECT coalesce(sum(amount), 0) FROM ledger_entries
   WHERE wallet_id = $1 AND bucket = 'AVAILABLE'.
4. If available < amount -> DomainValidationError('…', 'INSUFFICIENT_FUNDS').
5. INSERT INTO wallet.holds (wallet_id, payment_id, amount, status='ACTIVE')
   ON CONFLICT (payment_id) DO NOTHING RETURNING *.
   - If a row is returned, this is the first hold.
   - If no row is returned, load the existing hold:
       * same amount  -> return it (idempotent replay, write nothing);
       * different    -> 409 HOLD_AMOUNT_MISMATCH;
       * any status   -> return it (the hold already progressed).
6. On the first hold only, insert one ledger transaction:
   reference = 'hold:' || paymentId
   entries:
     (walletId, -amount, bucket='AVAILABLE', entry_type='HOLD', hold_id, payment_id)
     (walletId, +amount, bucket='HELD',      entry_type='HOLD', hold_id, payment_id)
7. audit.record({
     action: 'wallet.hold.succeeded',
     entityType: 'hold',
     entityId: holdId,
     actorId,
     details: { paymentId, walletId, amount }
   }, tx)
8. Commit and return the hold view.
```

The two entries are on the same wallet and sum to zero, so the existing deferred zero-sum trigger accepts them.

### 5.5 Idempotency and replay

Three independent guards:

1. `holds.payment_id` unique — one hold per payment.
2. `ledger_transactions.reference` unique — one ledger transaction per `hold:<paymentId>`.
3. `ON CONFLICT DO NOTHING` plus a load of the existing hold — a concurrent duplicate returns the original hold instead of writing twice.

Replaying the same `paymentId` with the same amount returns the original hold and writes no ledger entries and no audit row. A different amount is a conflict.

### 5.6 Balance semantics

Add `getWalletBalances(walletId)` returning exact strings:

```text
available = SUM(amount) WHERE bucket = 'AVAILABLE'
held      = SUM(amount) WHERE bucket = 'HELD'
total     = SUM(amount)
```

Keep `getWalletBalance` returning **available** for compatibility. With no holds, available equals the current total, so existing e2e tests keep passing. #38 exposes the three values.

Do not add a global non-negative trigger. Existing fixtures debit unfunded wallets; the hold check is the only place that needs `available >= amount`.

### 5.7 Files

```text
src/modules/wallets/
  wallet-ledger/domain/hold.ts
  wallet-ledger/domain/hold-status.ts
  wallet-ledger/application/wallet-hold.port.ts
  wallet-ledger/application/wallet-hold.service.ts
  wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.ts   # extend
  wallet-ledger/wallet-ledger.module.ts                              # wire
  infrastructure/wallet-ledger.schema.ts                             # extend
  index.ts                                                           # export hold types
```

`wallet-hold.port.ts`:

```text
holdFunds(input: HoldFundsInput): Promise<HoldView>
getWalletBalances(walletId: string): Promise<WalletBalances>
```

`HoldFundsInput`: `paymentId`, `walletId`, `amount`, `actorId`, optional `reason`.

### 5.8 Tests (real PostgreSQL)

1. A hold moves the amount from available to held; the three balances are exact.
2. Insufficient funds throws `INSUFFICIENT_FUNDS`, writes no hold and no ledger rows, and leaves available unchanged.
3. Same `paymentId` + same amount replays: one hold, one ledger transaction, no audit duplicate.
4. Same `paymentId` + different amount returns a conflict.
5. `Promise.all` with two holds of 800 on a 1000 wallet: exactly one succeeds, one fails with `INSUFFICIENT_FUNDS`, available is 200, held is 800, available never goes negative.
6. Two concurrent requests with the same `paymentId`: one hold, one ledger transaction, both callers see the same hold id.
7. Concurrent multi-wallet ledger writes do not deadlock; the sorted lock order is exercised.
8. A failing audit port rolls back the hold and the ledger transaction (real DB, fake audit adapter — the database is never mocked).
9. The hold row is visible from a second connection immediately after `holdFunds` resolves, proving the hold commits before any caller can reach the biller.
10. Existing ledger immutability and zero-sum tests remain green.
11. The deferred zero-sum trigger still rejects an unbalanced hold insert.

### 5.9 Migration steps

1. Create `wallet.holds` first.
2. Add the ledger columns with defaults and the FK to `holds`.
3. Add checks, indexes and the status/timestamp constraint.
4. Run `pnpm --filter api db:generate` after #33 is merged; do not hand-edit the #33 migration.
5. Run the full wallet e2e suite.

### 5.10 Out of scope for #34

- Payment persistence, `FUNDS_HELD` state transition and biller dispatch. #34 returns a committed hold; #56 calls the biller after that.
- Capture/release/refund.
- Limits, verification and account status.
- Fee or commission amounts.

### 5.11 Definition of done for #34

- Failing concurrency test committed first.
- Wallet row locked before every balance read.
- Real-PostgreSQL `Promise.all` test never goes negative.
- Hold commits before the use case returns, proved from a separate connection.
- Idempotent replay and conflicting amount covered.
- Audit row commits or rolls back with the hold.
- No account/limit logic added.
- ADR 0008 added.
- Prompt-log entry added.

---

## 6. Phase 3 — #35 Capture, release and refund of a hold

### 6.1 Hold state machine

```text
ACTIVE --capture--> CAPTURED   (final)
ACTIVE --release--> RELEASED   (final)
```

- A captured hold cannot be released by #35.
- A released hold cannot be captured.
- Support refunds of a COMPLETED payment are a separate future flow and do not reuse this transition.
- Every transition is guarded by `UPDATE … WHERE status = 'ACTIVE' RETURNING *`, followed by a load of the current row when no update happens. The hold row is locked `FOR UPDATE` before the update so capture and release serialize.

### 6.2 Capture postings

Input:

```text
captureHold({
  paymentId,
  billAmount,      // payment.amount
  fee,             // payment.fee
  commission,      // 0 when there is no agent
  billerId,
  actorId
})
```

Validation:

- hold exists and is `ACTIVE` (or `CAPTURED` for replay; `RELEASED` is a conflict);
- `billAmount > 0`, `fee >= 0`, `0 <= commission <= fee`;
- `billAmount + fee == hold.amount` exactly;
- if `commission > 0`, the agent wallet exists.

Ledger transaction `reference = 'capture:' || paymentId`:

| Wallet | Amount | Bucket | Entry type |
|---|---|---|---|
| customer | `-hold.amount` | `HELD` | `CHARGE` |
| biller clearing | `+billAmount` | `AVAILABLE` | `CHARGE` |
| platform fee | `+(fee − commission)` | `AVAILABLE` | `FEE_INCOME` |
| agent | `+commission` | `AVAILABLE` | `COMMISSION` |

Skip any zero leg (`fee − commission = 0` or `commission = 0`); the ledger rejects zero amounts. The transaction sums to zero. The customer wallet is locked before the hold is read; the hold row is locked before the status update.

### 6.3 Release postings

Input: `releaseHold({ paymentId, actorId, reason? })`.

Ledger transaction `reference = 'release:' || paymentId`:

| Wallet | Amount | Bucket | Entry type |
|---|---|---|---|
| customer | `+hold.amount` | `AVAILABLE` | `HOLD_RELEASE` |
| customer | `-hold.amount` | `HELD` | `HOLD_RELEASE` |

The customer wallet is locked, the hold row is locked, the status becomes `RELEASED` with `released_at`, and the audit row is written in the same transaction.

### 6.4 Idempotency

| Operation | First call | Replay | Conflict |
|---|---|---|---|
| `captureHold` | ACTIVE → CAPTURED, post ledger, audit | CAPTURED → return the original result, no new rows | RELEASED → `HOLD_ALREADY_RELEASED` |
| `releaseHold` | ACTIVE → RELEASED, post ledger, audit | RELEASED → return the original result, no new rows | CAPTURED → `HOLD_ALREADY_CAPTURED` |

Concurrent capture and release on the same hold: the `FOR UPDATE` lock lets exactly one transition win; the other sees the new status and replays or conflicts.

### 6.5 System wallets

#35 adds to `wallet.wallets`:

- `system_key text` nullable, unique when present;
- `account_id` becomes nullable;
- `wallets_owner_ck`:

```text
(account_id IS NOT NULL AND system_key IS NULL)
OR (account_id IS NULL AND system_key IS NOT NULL)
```

`ensureSystemWallet(type, key)` inside the capture transaction:

```text
INSERT INTO wallet.wallets (wallet_type, currency, system_key)
VALUES ($type, 'EGP', $key)
ON CONFLICT (system_key) DO NOTHING
RETURNING *;
-- if no row, SELECT … WHERE system_key = $key;
```

Keys:

- `biller:<billerId>` → `BILLER_CLEARING`;
- `platform:fee` → `PLATFORM_FEE`.

Agent wallets are ordinary wallets with `wallet_type = 'AGENT'`; if the agent wallet is missing, capture fails with `AGENT_WALLET_NOT_FOUND` rather than silently creating one.

### 6.6 Files

```text
src/modules/wallets/
  wallet-ledger/domain/hold.ts                         # capture/release methods
  wallet-ledger/domain/hold-status.ts                  # transitions
  wallet-ledger/application/wallet-hold.port.ts        # capture/release inputs
  wallet-ledger/application/wallet-hold.service.ts
  wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.ts
  wallet-ledger/infrastructure/drizzle-system-wallet.repository.ts
  infrastructure/wallet-ledger.schema.ts
  wallet-ledger/wallet-ledger.module.ts
  index.ts
```

### 6.7 Tests (real PostgreSQL)

1. Capture an ACTIVE hold: customer held becomes zero; biller clearing, fee income and agent commission are exact; the hold is `CAPTURED`; the transaction sums to zero.
2. Capture replay: no new ledger rows and no new audit row.
3. Capture after release: `HOLD_ALREADY_RELEASED`.
4. Release an ACTIVE hold: held becomes zero and available is restored exactly; the hold is `RELEASED`.
5. Release twice: balances unchanged, no new ledger row, no new audit row.
6. Release after capture: `HOLD_ALREADY_CAPTURED`.
7. Concurrent capture and release on one hold: exactly one wins; balances and status agree.
8. Two captures for different payments into the same biller clearing wallet both succeed and the clearing balance is the sum.
9. Two concurrent captures for the same payment: one ledger transaction, both callers see the same result.
10. Fee split: `fee = 10`, `commission = 4` → fee income 6, agent 4; `fee = 0` → no fee leg; `commission = 0` → no commission leg.
11. `billAmount + fee != hold.amount` is rejected before any write.
12. Audit rows for capture and release; a failing audit rolls the whole operation back.
13. Every transaction produced by the suite sums to zero.
14. Existing hold and ledger tests remain green.

### 6.8 Migration steps

1. Add `system_key` and make `account_id` nullable; add the owner check and the unique `system_key` index.
2. Do not seed platform wallets in SQL; create them on demand inside the capture transaction so the migration stays independent of catalog data.
3. Regenerate after #34 is merged.
4. Run the full wallet e2e suite.

### 6.9 Out of scope for #35

- Fee strategies and promotion windows (#39–#41). #35 accepts the exact fee and commission.
- Support refunds of completed payments (FR-27).
- Payment persistence and lifecycle wiring (#56).
- Reconciliation and settlement.

### 6.10 Definition of done for #35

- Failing capture/release/idempotency tests committed first.
- Real-PostgreSQL tests for capture, release, replay and concurrency.
- Every ledger transaction sums to zero.
- Capture posts biller payable, fee income and agent commission.
- Release returns held funds to available; a second release changes nothing.
- Audit rows commit or roll back with each operation.
- ADR 0009 added.
- Prompt-log entry added.

---

## 7. Cross-phase contracts

### 7.1 Ledger entry types

| `entry_type` | `bucket` | Sign | Phase |
|---|---|---|---|
| `TOPUP` | `AVAILABLE` | `+` | #38 |
| `HOLD` | `AVAILABLE` | `−` | #34 |
| `HOLD` | `HELD` | `+` | #34 |
| `HOLD_RELEASE` | `HELD` | `−` | #35 |
| `HOLD_RELEASE` | `AVAILABLE` | `+` | #35 |
| `CHARGE` | `HELD` | `−` | #35 |
| `CHARGE` | `AVAILABLE` | `+` (biller clearing) | #35 |
| `FEE_INCOME` | `AVAILABLE` | `+` | #35 |
| `COMMISSION` | `AVAILABLE` | `+` | #35 |
| `REFUND` | `AVAILABLE` | `+` | future FR-27 |
| `ADJUSTMENT` | either | `±` | legacy / generic tests |

### 7.2 Zero-sum examples

Hold 100:

```text
customer  −100  AVAILABLE  HOLD
customer  +100  HELD       HOLD
sum = 0
```

Capture with bill 90, fee 10, commission 4:

```text
customer         −100  HELD       CHARGE
biller clearing   +90  AVAILABLE  CHARGE
platform fee       +6  AVAILABLE  FEE_INCOME
agent              +4  AVAILABLE  COMMISSION
sum = 0
```

Release 100:

```text
customer  +100  AVAILABLE  HOLD_RELEASE
customer  −100  HELD       HOLD_RELEASE
sum = 0
```

### 7.3 Audit actions

| Phase | Action |
|---|---|
| #33 | `account.customer.registered` |
| #33 | `account.verification.changed` |
| #34 | `wallet.hold.succeeded` |
| #35 | `wallet.hold.captured` |
| #35 | `wallet.hold.released` |
| #38 | `wallet.topup.succeeded` |

### 7.4 Lock order

1. For a single-wallet operation: lock that wallet.
2. For a multi-wallet operation: lock distinct wallet ids in ascending order.
3. Lock the wallet before reading a balance.
4. Lock the hold row before changing its status.
5. Never call another repository method that opens its own transaction from inside a transaction; use the internal `(tx, …)` helpers.

---

## 8. Migration and PR order

| Order | PR | Migration | Contents |
|---|---|---|---|
| 0 | PR 0 — module split (no issue) | none | move `accounts-wallet` → `wallets`; rename `AccountsWalletModule` → `WalletsModule`; update imports in `app.module.ts` and `wallet-ledger.e2e-spec.ts`; no behaviour change |
| 1 | #33 | `…_accounts_registration` | `accounts.account`; copy/drop `wallet.users`; `wallets.account_id` rename + FK; `wallet_type` + `currency`; `audit` schema/table/trigger |
| 2 | #34 | `…_wallet_holds` | `ledger_entries.bucket/entry_type/hold_id/payment_id`; `wallet.holds` and its constraints |
| 3 | #35 | `…_system_wallets` | `wallets.system_key`; `wallets.account_id` nullable; owner check; unique `system_key` |

Rules:

- PR 0 is move-only: no schema file content changes, no behaviour change, no migration. It must leave the unit and e2e suites green.
- #33 rebases on PR 0; it is the first PR that adds `accounts`, changes `wallet.wallets` and stops the wallet repository writing `wallet.users`.
- Generate each migration with `pnpm --filter api db:generate`; never edit an applied migration.
- The #33 migration includes an explicit data copy/drop; review it line by line before applying.
- Rebase #34 on #33 and regenerate; rebase #35 on #34 and regenerate.
- Do not run #33 and #34 as parallel schema-changing branches.
- Keep the #33 migration free of holds/buckets; keep the #34 migration free of account/verification changes.

Suggested commits:

**PR 0**

1. `refactor(wallets): move accounts-wallet ledger into wallets module`
2. `refactor(wallets): rename AccountsWalletModule to WalletsModule`
3. `docs: record the accounts/wallets module split`

**#33**

1. `test(accounts): add failing registration, login and verification e2e`
2. `feat(audit): add minimal append-only audit log and AuditPort`
3. `feat(settings): add temporary typed limits provider`
4. `feat(accounts): add accounts schema and migrate users`
5. `feat(accounts): register customer with wallet, token and audit`
6. `feat(accounts): login, current account and admin verification`
7. `docs: update openapi, ADRs and prompt log`

**#34**

1. `test(wallet): add failing hold and concurrency e2e`
2. `feat(wallet): add ledger buckets and holds schema`
3. `feat(wallet): hold funds under wallet row lock`
4. `docs: add wallet hold ADR`

**#35**

1. `test(wallet): add failing capture and release e2e`
2. `feat(wallet): capture and release holds`
3. `feat(wallet): add system wallets for clearing and fees`
4. `docs: add capture/release ADR`

---

## 9. Test matrix

| Phase | Scenario | Level | Real DB |
|---|---|---|---|
| PR 0 | Module move keeps unit tests green | unit | no |
| PR 0 | Wallet e2e passes against the moved module paths | e2e | yes |
| PR 0 | Boundary test sees `accounts`-free `wallets` and `wallets`-free accounts | unit | no |
| #33 | Register creates account + wallet + audit | e2e | yes |
| #33 | Account/wallet linked by `account_id` | e2e | yes |
| #33 | Duplicate identifier / phone | e2e | yes |
| #33 | Login success / wrong password / unknown / blocked | e2e | yes |
| #33 | `GET /v1/auth/me` + limits | e2e | yes |
| #33 | Admin upgrade + audit | e2e | yes |
| #33 | Same-level no-op | e2e | yes |
| #33 | Audit failure rolls back registration | e2e | yes |
| #33 | Token claims | unit/e2e | no/yes |
| #33 | Temporary limits provider mapping | unit | no |
| #34 | Hold moves available → held | e2e | yes |
| #34 | Insufficient funds writes nothing | e2e | yes |
| #34 | Same paymentId replay | e2e | yes |
| #34 | Same paymentId different amount | e2e | yes |
| #34 | `Promise.all` two holds, one succeeds | e2e | yes |
| #34 | Concurrent same paymentId | e2e | yes |
| #34 | Audit failure rolls back hold | e2e | yes |
| #34 | Hold visible before biller call | e2e | yes |
| #34 | Multi-wallet lock order | e2e | yes |
| #35 | Capture splits bill/fee/commission | e2e | yes |
| #35 | Capture replay | e2e | yes |
| #35 | Release restores available | e2e | yes |
| #35 | Release twice changes nothing | e2e | yes |
| #35 | Capture after release / release after capture | e2e | yes |
| #35 | Concurrent capture + release | e2e | yes |
| #35 | Two captures into one clearing wallet | e2e | yes |
| #35 | Zero-fee / zero-commission legs | e2e | yes |
| #35 | Zero-sum across all transactions | e2e | yes |

CI currently runs `pnpm --filter api test` (unit tests) only. Run the e2e suites locally with:

```sh
cd apps/api
pnpm exec vitest run --config ./vitest.config.e2e.ts test/accounts.e2e-spec.ts
pnpm exec vitest run --config ./vitest.config.e2e.ts test/wallet-ledger.e2e-spec.ts
pnpm exec vitest run --config ./vitest.config.e2e.ts test/wallet-holds.e2e-spec.ts
pnpm exec vitest run --config ./vitest.config.e2e.ts test/wallet-capture-release.e2e-spec.ts
```

Consider adding an e2e CI job under #52 so the concurrency proof is not only local.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| The module split balloons into a behaviour change | PR 0 is move-only; the `WalletOwner` → `accountId` change and the `wallet.users` write removal happen in #33 with tests |
| `wallets` starts importing `accounts` | The boundary test rejects non-`index.js` cross-module imports; `wallets` has no reason to import `accounts` because the FK is SQL-only |
| Cross-schema FK and migration order | Review the #33 SQL line by line; copy accounts before dropping `wallet.users`; swap the FK before the drop |
| `db:generate` drops the hand-written cross-schema FK | The FK is not declared in Drizzle; after each `db:generate` check that the new migration contains no `DROP CONSTRAINT wallets_account_id_fkey` |
| Cross-module transaction composition | `DrizzleAccountTransaction` binds accounts, wallet provisioning and audit to one transaction; wallet never imports accounts |
| `wallet.users` drop breaks tests | Update `wallet-ledger.e2e-spec.ts` to create accounts through a helper; run the full e2e suite |
| #33 grows beyond one day | Commit split; temporary config limits; registration + login first, optional audit-of-login |
| Two audit implementations | Shared `AuditPort`/`audit_log` lands in #33; #34/#35 reuse it |
| Temporary limits become permanent | Explicit `TEMPORARY (#37)` header comment and ADR 0007; #37 owns the replacement |
| Append-only ledger blocks a backfill | Add columns with defaults; never `UPDATE` existing ledger rows |
| Deadlock between hold and multi-wallet writes | Lock distinct wallet ids in ascending order |
| Capture and release race | Lock the hold row `FOR UPDATE`; guard the status update |
| System wallet owner design | `account_id` nullable + unique `system_key` + owner check |
| CI does not run e2e | Run locally; add an e2e job under #52 |
| No payment persistence | #34/#35 expose wallet primitives; #56 wires the payment lifecycle |
| Limits are read but not enforced | Documented: enforcement is #43/#16/#56, not #33 |
| Email/phone verification flows are not built | #33 validates formats and stores values; real verification is a later notification/auth feature |
| OpenAPI drift | Update the spec in #33; add controller tests |

---

## 11. Approval gate

PR 0 is implemented and green. The nine decisions (D0–D8) stand; the next open item is #33, which needs its own go-ahead because it changes the database.

Recommended next step: **#33** — failing registration/login/verification e2e tests, the minimal audit module, the `accounts` schema migration and the account/wallet unit of work.

No #33 implementation starts until that step is explicitly requested.
