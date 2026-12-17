# Issue #58 — Agent pays on behalf of a customer: implementation plan

- **Status:** Approved. All five open decisions were confirmed by the user on 2026-12-17.
- **Scope:** Allow an authenticated active agent to initiate a bill payment on behalf of an active, pre-associated customer through `POST /v1/agent/payments`, reusing the existing payment orchestration, wallet hold/capture, biller outcome handler, idempotency, outbox, and audit conventions while enforcing both `singlePaymentLimit` and `dailyLimit` on the paying account and posting server-calculated commission only on `COMPLETED`.

---

## 1. Approved decisions

1. **Paying wallet:** The authenticated agent's own wallet funds the payment (`holdFunds` and `captureHold` debit the agent's wallet).
2. **Agent–customer association:** Pre-associated customers only, backed by `accounts.agent_customer_associations` (`status = 'active'`). Unknown, non-customer, or unassociated `customerId` values return an identical `404` (`AGENT_CUSTOMER_NOT_FOUND`) without PII to prevent IDOR enumeration.
3. **Commission beneficiary & wallet pre-check:** The authenticated agent's own `AGENT` wallet is both the paying wallet and the commission beneficiary (`agentWalletId`). A missing wallet (`404 AGENT_WALLET_NOT_FOUND`) or a non-`AGENT` wallet (`422 AGENT_WALLET_REQUIRED`) is rejected before any hold, limit reservation, or biller call.
4. **Limits follow the paying account:** Both `singlePaymentLimit` and `dailyLimit` are evaluated against the paying account (`payingAccountId` = authenticated `agentId`), not the customer account. Reservation runs inside the payment creation transaction, finalizes on `COMPLETED`, releases on `FAILED`, and stays `ACTIVE` on `UNKNOWN`/timeout. `DrizzlePaymentLimitUsageAdapter` filters by `payments.paying_account_id`.
5. **Safe agent response and error projection:** `POST /v1/agent/payments` returns a safe projection (`id`, `reference`, `billerCode`, `serviceCode`, `amount`, `fee`, `commission`, `total`, `currency`, `status`, `billerReference`) with no `customerId`, no customer PII (name, phone, email, verification level), no `customerInputs`, and no wallet IDs or balances. On `202 UNKNOWN`, `commission` is `"0.00"` and `billerReference` is `null`.

### Strictly out of scope

- Agent onboarding, association management HTTP endpoints, agent settlement/payouts, commission withdrawal, reporting dashboards, and scheduled `UNKNOWN` re-query.
- Altering customer payment (`POST /v1/payments`) behavior or its existing limit/audit behavior.

---

## 2. Identity and schema model

| Concept | Persisted field | Meaning on agent payment |
|---|---|---|
| Customer / beneficiary | `payments.payment.customer_id` | Pre-associated customer account ID |
| Acting agent / initiator | `payments.payment.agent_id` | Authenticated agent principal ID (`req.user.id`) |
| Paying account (limits / ownership) | `payments.payment.paying_account_id` | Authenticated agent account ID (backfilled to `customer_id` on historical rows) |
| Paying wallet (hold / debit) | `payments.payment.paying_wallet_id` & `wallet.holds.wallet_id` | Authenticated agent's `AGENT` wallet ID |
| Commission beneficiary wallet | `payments.payment.agent_wallet_id` | Authenticated agent's `AGENT` wallet ID |

### Schema migrations

1. `accounts.agent_customer_associations` (`id`, `agent_id`, `customer_id`, `status`, `created_at`, `updated_at`) with same-schema FKs to `accounts.account(id)`, unique `(agent_id, customer_id)`, `agent_id <> customer_id`, and `status IN ('active', 'revoked')`.
2. `payments.payment.paying_account_id` (`text NOT NULL` after backfilling existing rows from `customer_id`), `payments.payment.paying_wallet_id` (`uuid`, nullable for historical rows), index `(paying_account_id, status, updated_at)`, and cross-schema FKs in reviewed migration SQL to `accounts.account(id)` and `wallet.wallets(id)`.

---

## 3. API contract (`POST /v1/agent/payments`)

- Guarded by `@Roles(Role.Agent)` and `@CurrentUser()`.
- Required `Idempotency-Key` header (non-empty, max 200 chars), scoped to `(agentId, key)` with `customerId` included in the request hash (`inquiryId` remains excluded).
- Strict Zod body (`z.strictObject`): `{ customerId, billerCode, serviceCode, customerInputs, inquiryId? }`. Client-supplied `agentId`, `walletId`, `payingAccountId`, `payingWalletId`, `agentWalletId`, `amount`, `fee`, `total`, or `commission` fields are rejected (`400 Bad Request`).
- Responses:
  - `200 OK`: payment `COMPLETED`, commission posted to agent's `AGENT` wallet.
  - `202 Accepted`: biller `TIMEOUT` -> `UNKNOWN`, hold & limit reservation stay `ACTIVE`, `commission: "0.00"`, `billerReference: null`.
  - `400` malformed body / extra fields; `401` unauthenticated; `403` wrong role or blocked agent; `404` unassociated/unknown/non-customer target, missing agent wallet, unknown service, or bill not found; `409` inactive associated customer, idempotency conflict, or daily limit exceeded; `422` missing/invalid `Idempotency-Key`, non-`AGENT` wallet, invalid inputs, amount out of catalog range, `singlePaymentLimit` exceeded, or insufficient funds; `502` biller unavailable or unsupported payment result.

---

## 4. Architecture and commit sequence

1. **Docs plan:** Record approved Issue #58 plan.
2. **Accounts module:** Add `agent_customer_associations` schema + migration, `AGENT_CUSTOMER_AUTHORIZATION_PORT`, `AgentCustomerAuthorizationService`, `DrizzleAgentCustomerAuthorizationRepository`, and unit tests.
3. **Payments schema & usage:** Persist `payingAccountId` and `payingWalletId` on `Payment` + schema + migration (backfill `paying_account_id = customer_id`), update `DrizzlePaymentLimitUsageAdapter` to filter by `paying_account_id`.
4. **Fraud limits & outcome settlement:** Enforce `singlePaymentLimit` + `dailyLimit` in `ReserveAccountLimitUseCase`, add outer-transaction support to `DrizzleAccountLimitRepository`, and register `FRAUD_ACCOUNT_LIMIT_PORT` with `PaymentsModule`'s `PaymentLimitSettlementRegistry` so `BillerOutcomeHandler` finalizes on `COMPLETED` and releases on `FAILED` atomically without creating a Nest module cycle.
5. **Failing tests (TDD):** Add failing unit specs and real-PostgreSQL + ElectroCo mock e2e suite (`agent-payment.e2e-spec.ts`) covering authorization/IDOR, limits on paying account, happy path + commission capture, timeout/`UNKNOWN` without commission, and idempotent replay.
6. **Orchestration & API:** Share payment workflow logic in `payment-orchestration` (`ExecutePaymentWorkflow`), expose `CreateAgentPaymentService` and `AgentPaymentCreationController` (`POST /v1/agent/payments`), and verify all unit, architecture, OpenAPI, and e2e tests pass.
7. **Documentation:** Update `docs/openapi.json`, add ADR `0021`, add `docs/design/agent-payment-sequence-diagram.mmd`, update `docs/design/erd.mmd` and `docs/design/domain-class.mmd`, update `docs/prompt-log.md` and `docs/prompts/`, and open PR.
