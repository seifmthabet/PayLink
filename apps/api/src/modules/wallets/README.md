# Wallets

Owns `wallet.wallets`, `wallet.ledger_transactions`, `wallet.ledger_entries`, and
`wallet.wallet_holds`, exposed through `WalletLedgerService`,
`WalletHoldService`, and the wallet ports in `index.ts`.

## Dependency boundary & agent cash top-up (accepted risk)

`AccountsModule` imports `WalletsModule` to provision a wallet atomically when an
account registers. To keep the module graph acyclic, `WalletsModule` **never**
imports `AccountsModule`.

- `POST /v1/wallet/top-ups` (agent cash top-up) accepts a `customerId` from an
  authenticated agent, verifies that a `CUSTOMER` wallet exists for that
  `accountId` (backed by the cross-schema foreign key to `accounts.account`),
  and requires an `Idempotency-Key`.
- **Accepted risk:** `wallets` does not query `accounts.account.status` (e.g.,
  `blocked`) or account role directly during agent cash top-up. If blocking cash
  top-ups to suspended accounts is required later, introduce a decoupled
  `ACCOUNT_STATUS_PORT` outside `wallets -> accounts` rather than importing
  `AccountsModule`.

## Safe wallet changes

Wallet balances are derived from immutable ledger entries; holds reserve value
without deleting or editing prior entries. Balance-changing writes lock wallet
rows and commit ledger entries, hold state, and audit records in one database
transaction. Keep payment settlement on the `BillerOutcomeHandler` path
documented in the [API guide](../../../README.md#money-path) so payment status
and wallet settlement cannot diverge.

Relevant implementation checks are `pnpm --filter api test` and the wallet or
payment end-to-end specs under `apps/api/test/` (the e2e configuration requires
Docker for PostgreSQL and RabbitMQ test containers).
