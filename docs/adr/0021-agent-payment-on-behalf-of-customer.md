# 0021. Agent pays on behalf of a customer

- Status: Accepted
- Date: 2026-12-17
- Issue: #58 (Agent pays on behalf of a customer)
- Modules: `apps/api/src/modules/accounts`,
  `apps/api/src/modules/fraud`, `apps/api/src/modules/payments`,
  `apps/api/src/modules/payment-orchestration`, `apps/api/src/modules/wallets`

## Context

Issue #58 requires an agent-specific payment endpoint (`POST /v1/agent/payments`)
allowing an authenticated agent to initiate a bill payment on behalf of a
customer while keeping the agent, customer, paying account, and commission
beneficiary distinct, enforcing limits against the paying account, and posting
commission only when the payment completes.

Five product and security decisions were confirmed before implementation:

1. **Paying wallet:** the authenticated agent's own wallet funds the payment.
2. **Agent–customer scope:** pre-associated customers only.
3. **Commission beneficiary:** the authenticated agent's own `AGENT` wallet; a
   missing or non-`AGENT` wallet is rejected before holding funds.
4. **Limits:** both `singlePaymentLimit` and `dailyLimit` are enforced on the
   paying account.
5. **Safe projections:** agent payment responses and error payloads omit
   `customerId`, customer PII, customer inputs, and wallet IDs/balances.

## Decision

### 1. Explicit agent–customer association in `accounts`

`accounts.agent_customer_associations` stores `(agent_id, customer_id, status)`
with same-schema foreign keys to `accounts.account(id)`, unique `(agent_id,
customer_id)`, `agent_id <> customer_id`, and `status IN ('active', 'revoked')`.

`AccountsModule` exposes `AGENT_CUSTOMER_AUTHORIZATION_PORT` backed by
`AgentCustomerAuthorizationService`. It validates the authenticated agent in
PostgreSQL (role `agent`, status `active`), checks an active association row and
customer role (`customer`), and checks customer status (`active`). Unknown,
unassociated, and non-customer targets all return the identical safe `404`
`AGENT_CUSTOMER_NOT_FOUND` error without PII to prevent IDOR enumeration, while
writing a `payment.agent_authorization.denied` audit entry.

### 2. Distinct paying account and paying wallet on `payments.payment`

`payments.payment` gains:

- `paying_account_id text NOT NULL` (backfilled from `customer_id` for existing
  customer rows, with cross-schema FK to `accounts.account(id)` in the
  migration SQL and index `(paying_account_id, status, updated_at)`);
- `paying_wallet_id uuid` (nullable for historical rows, cross-schema FK to
  `wallet.wallets(id)` in the migration SQL).

For customer payments, `customerId = payingAccountId = actorId` and
`commission = 0.00`. For agent payments, `customerId` records the beneficiary
customer, while `agentId = payingAccountId = authenticated agentId` and
`payingWalletId = agentWalletId = agent's AGENT wallet id`.

`DrizzlePaymentLimitUsageAdapter.getCompletedUsage` filters on
`payments.paying_account_id` instead of `payments.customer_id` so completed daily
spend always follows the actual paying account.

### 3. Pre-hold wallet verification and shared orchestration workflow

`PaymentOrchestrationModule` extracts the shared creation pipeline into
`ExecutePaymentWorkflow`, reused by both `CreatePaymentService` and
`CreateAgentPaymentService`.

Before opening the creation transaction or holding funds,
`CreateAgentPaymentService` resolves the agent's wallet and rejects missing
(`404 AGENT_WALLET_NOT_FOUND`) or non-`AGENT` (`422 AGENT_WALLET_REQUIRED`)
wallets. Request validation (`createAgentPaymentSchema`) uses `z.strictObject`
and rejects any client-supplied `agentId`, wallet IDs, or monetary fields.
Idempotency keys are scoped to `(agentId, Idempotency-Key)` and the request hash
includes `customerId` (while continuing to exclude correlation-only `inquiryId`).

### 4. Paying-account limits (`singlePaymentLimit` + `dailyLimit`) and outcome settlement

`ReserveAccountLimitUseCase` enforces `singlePaymentLimit` (`422
SINGLE_PAYMENT_LIMIT_EXCEEDED`) before reserving against `dailyLimit` (`409
ACCOUNT_LIMIT_EXCEEDED`) using the paying account's verification level.
`DrizzleAccountLimitRepository` accepts an optional outer `transaction` so the
agent payment creation transaction reserves the limit atomically alongside
payment creation, wallet hold, `payment.agent_initiated` audit, and provisional
`202` idempotency binding.

To finalize on `COMPLETED` and release on `FAILED` inside `BillerOutcomeHandler`'s
existing outcome transaction without creating a Nest module cycle between
`PaymentsModule` and `FraudModule`, `PaymentsModule` owns
`PAYMENT_LIMIT_SETTLEMENT_REGISTRY` (`PaymentLimitSettlementRegistry`) and
`FraudModule` registers `FRAUD_ACCOUNT_LIMIT_PORT` on module init. On
`UNKNOWN`/timeout, the reservation remains `ACTIVE` and no commission is posted.

### 5. Commission posted solely on `COMPLETED`

`CreateAgentPaymentService` sets `commission = feeQuote.commission` (40% of the
effective fee) on the payment aggregate, and returns a safe projection containing
`commission` (`"0.00"` on `202 UNKNOWN`, `payment.commission` on `200 COMPLETED`).
Commission is credited to the agent's `AGENT` wallet solely inside
`BillerOutcomeHandler.applyBillerOutcome` via `WalletHoldPort.captureHold` when
the payment reaches `COMPLETED`. On `REFUSED`, `CreateAgentPaymentService` routes
through `applyBillerOutcome(FAILED)` to release the hold and limit reservation
with zero commission and returns `422 PAYMENT_BILLER_REFUSED`.

## Verification

- Unit tests cover `AgentCustomerAuthorizationService`, `Payment` paying-account
  fields, `ReserveAccountLimitUseCase` single + daily limits, `BillerOutcomeHandler`
  limit settlement, `createAgentPaymentSchema`, and `CreateAgentPaymentService`.
- `apps/api/test/agent-payment.e2e-spec.ts` verifies against real PostgreSQL and
  the in-process ElectroCo mock: authentication/role/IDOR enforcement, agent
  `AGENT` wallet hold & `COMPLETED` commission capture, `202 UNKNOWN` timeout
  without commission, paying-account `dailyLimit` and `singlePaymentLimit`
  enforcement, non-`AGENT` wallet rejection, `REFUSED` hold/limit release, and
  idempotent replay.
- `payment-happy-path.e2e-spec.ts`, `payment-timeout.e2e-spec.ts`, and
  `payment-outcome.e2e-spec.ts` confirm existing customer payment behavior is
  unchanged.
