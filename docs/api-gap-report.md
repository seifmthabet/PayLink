# API Gap Report — `apps/api` vs supplied OpenAPI 1.1.0

**Date:** 2026-12-14 (baseline) · **Status update:** 2026-12-18  
**Target contract:** supplied PayLink OpenAPI `3.1.0`, info version **1.1.0**
(47 paths, **52 operations**, 65 schemas).  
**Codebase:** `apps/api` (NestJS 12, ESM, Drizzle/PostgreSQL).  
**Related:** [module and boundary review](./api-modules-report.md) ·
[refactor and bug-fix plan](./refactor-plan.md) ·
[web gap report](./web-gap-report.md)

> **Contract source of truth.** The supplied **1.1.0** spec lives in
> `apps/web/openapi/openapi.json` (47 paths / 52 operations, `x-required-roles`).
> `docs/openapi.yaml` is still **1.0.0** (35 paths / 36 operations), and
> `apps/api` is not yet tested against the 1.1.0 spec. Wiring the contract
> tests to 1.1.0 is Phase 0 work.

---

## Status update — 2026-12-18 (tasks T11–T21; base `5a072a7`)

This update records the T11–T21 work: demo seed and one-command setup, card top-up/refusal verification, exact fee math, wallet/owner privacy mappers, biller read mapper and web fixed/open payment flow, one real k6 read-load run, support block/unblock aliases, admin reconciliation trigger, scoped payments list, OpenAPI sync and notifications/request IDs/422 validation. The baseline below is kept as the historical pre-T11 report.

### Verification evidence for this update

| Check | Result |
| --- | --- |
| API `tsc --noEmit` | pass |
| Web `tsc --noEmit` | pass |
| `pnpm --filter api openapi:generate` and `openapi:check` | pass; `docs/openapi.json` is current |
| `openapi-contract.spec.ts` | **3/3 passed** |
| `notifications-api.e2e-spec.ts` | **3/3 passed** |
| `app-foundation.spec.ts` | **9/9 passed** |
| `accounts.e2e-spec.ts` | **21/21 passed** |
| `wallet-topup.e2e-spec.ts` | **4/4 passed** |
| `biller-catalog.e2e-spec.ts` | **33/33 passed** |
| `bill-inquiry.e2e-spec.ts` | **15/15 passed** |
| `payment-happy-path.e2e-spec.ts` | **5/5 passed** |
| `payment-lookup.e2e-spec.ts` | **14/14 passed** |
| `aquaco-refusal.e2e-spec.ts` | **3/3 passed** |
| `reconciliation-rabbitmq.e2e-spec.ts` | **3/3 passed** |
| Wallet/fee/TopUpNet callback focused unit + contract tests | **23/23 passed** |
| Web `PayPage.test.tsx` | **21/21 passed** |
| k6 `scripts/k6/read-heavy.js` | 8 VUs / 8s; 502 iterations; 2,511 requests; 0 failed; 100% checks (3,013/3,013); p95 11.96 ms; thresholds passed |
| Full `pnpm --filter api test`, full `test:e2e`, lint | not run for this update |
| Browser visual check of web UI | not performed |

### Contract artifacts now

- The supplied **1.1.0** spec remains in `apps/web/openapi/openapi.json` (47 paths / 52 operations, `x-required-roles`).
- Generated `docs/openapi.json` is now **38 paths / 39 operations** (was 34/34). It includes `GET /v1/payments`, `GET /v1/notifications`, `POST /v1/support/users/{id}/block|unblock` and `POST /v1/admin/reconciliation/run`.
- `docs/openapi.json` is still **info version 1.0.0** with no `x-required-roles`; Swagger `BillerSecret` still maps to `x-topupnet-signature`. `test/openapi-contract.spec.ts` checks app routes against the generated file, not the 1.1.0 target contract.

### Endpoint coverage now

- **33 of 52** spec operations have a route at the exact 1.1.0 method/path (was 28).
- **0 operations exist only at a wrong path**: support block/unblock aliases now exist at `/v1/support/users/{id}/block|unblock` (legacy `/v1/support/accounts/...` routes remain).
- **19 operations are still missing** (list below).
- Extra routes not in 1.1.0: `GET /docs-json`, `PATCH /v1/admin/input-fields/{id}`, `POST /v1/admin/services/{id}/input-fields`, `POST /v1/support/accounts/{id}/block`, `POST /v1/support/accounts/{id}/unblock`, `GET /v1/support/reconciliation/reports/{businessDate}`.

#### Done in T11–T21

| Task | What is implemented | Evidence |
| --- | --- | --- |
| T11 demo seed + one-command setup | Deterministic idempotent seed (`apps/api/src/database/seed.ts`), Compose `seed` service, `scripts/demo-up.sh`, README quick start and demo instructions. Seed created 4 demo accounts/wallets, 4 billers, 2 top-ups; running twice added no duplicates. | `seed.ts`, `docker-compose.yaml`, `scripts/demo-up.sh`, `README.md`; local seed run twice and final `./scripts/demo-up.sh` exit 0 with all services healthy |
| T12 card top-up + refusal verification | Card top-up validation/duplicate/idempotent behavior covered; AquaCo suspended refusal covered. | `wallet-topup.e2e-spec.ts` 4/4; `aquaco-refusal.e2e-spec.ts` 3/3 |
| T13 exact fee math | Percentage fee schema accepts decimal strings; half-up rounding and tiered boundaries covered. | `fee-strategies.spec.ts` 8/8 |
| T14 wallet/owner privacy mappers | Wallet history now maps to public `WalletTransaction` fields (`type`, `direction`, `status`, `paymentReference`, `currency`, `description`); owner payment detail/list omit internal wallet/ledger/outbox fields. | `wallet-transaction.mapper.ts`, `wallet-transaction.mapper.spec.ts` 6/6; owner privacy in `payment-lookup.e2e-spec.ts` 14/14 |
| T15 biller read mapper + fixed/open flow | Catalog reads include biller `description`, service `code`/`amountMode` and typed input-field metadata; inquiry/payment support fixed and open amount modes with exact fee math; `ACCEPTED_PENDING` now returns 202 `SENT_TO_BILLER` with the hold active and resolves through the existing callback flow; web PayPage sends the fresh-quote payload for both modes. | `bill-inquiry.e2e-spec.ts` 15/15, `biller-catalog.e2e-spec.ts` 33/33, `payment-happy-path.e2e-spec.ts` 5/5, `PayPage.test.tsx` 21/21; real stack smoke: fixed ElectroCo 200 `COMPLETED` (`350.00 + 2.50 = 352.50`), open TopUpNet 202 then callback `COMPLETED` (`50.00 + 1.00 = 51.00`) |
| T16 k6 run | Read-heavy k6 script added and run against the demo stack. | `scripts/k6/read-heavy.js`; actual k6 result recorded above |
| T17 support block/unblock aliases | `/v1/support/users/{id}/block|unblock` aliases reuse the transactional account status service and audit path. | `accounts.e2e-spec.ts` 21/21 |
| T18 admin reconciliation trigger | `POST /v1/admin/reconciliation/run` returns 202 after publishing `reconciliation.run` through the existing RabbitMQ job publisher. | `reconciliation-rabbitmq.e2e-spec.ts` 3/3 |
| T19 scoped payments list | `GET /v1/payments` returns owner-scoped, status-filtered, paginated newest-first payments without internal wallet/ledger/outbox fields; agent commission is shown only to agents. | `payment-lookup.e2e-spec.ts` 14/14 |
| T20 OpenAPI sync | Regenerated `docs/openapi.json`, checked it is current, and kept API contract routes aligned. | `openapi:generate`, `openapi:check`, `openapi-contract.spec.ts` 3/3 |
| T21 request IDs, 422 validation, notifications | Request ID middleware honors valid `X-Request-Id` (or generates one), sets the response header and includes `requestId` in error bodies; Standard Schema/global request validation returns 422 `VALIDATION_ERROR` (malformed JSON and signed TopUpNet callback validation stay 400); `GET /v1/notifications` returns paginated recipient-safe notifications. | `notifications-api.e2e-spec.ts` 3/3, `app-foundation.spec.ts` 9/9, `topupnet-callback.contract.spec.ts` 9/9 |

#### Still missing routes (19)

| # | Operation |
| --- | --- |
| 10 | `GET /v1/admin/billers` |
| 12 | `GET /v1/admin/billers/{id}` |
| 23 | `POST /v1/payments/{reference}/refund-requests` |
| 24 | `POST /v1/support/refund-requests/{id}/approve` |
| 28 | `GET /v1/admin/promotions` |
| 37 | `GET /v1/admin/audit-log` |
| 38 | `GET /v1/admin/reports/daily-totals` |
| 39 | `GET /v1/agent/customers/lookup` |
| 40 | `GET /v1/admin/users` |
| 41 | `POST /v1/admin/users` |
| 42 | `GET /v1/support/users` |
| 43 | `GET /v1/support/payments` |
| 44 | `GET /v1/refund-requests` |
| 45 | `GET /v1/support/refund-requests` |
| 46 | `POST /v1/support/refund-requests/{id}/reject` |
| 47 | `POST /v1/admin/billers/{id}/enable` |
| 48 | `PATCH /v1/admin/promotions/{id}` |
| 50 | `GET /v1/admin/reconciliation/jobs` |
| 51 | `GET /v1/admin/reconciliation/jobs/{id}` |

#### Other gaps still open

- **Refund-request workflow is absent:** customer/support refund routes, model, approval/rejection and ledger convergence are still missing. The automatic biller-refusal `FAILED → REFUNDED` path is not the refund-request API.
- **Remaining admin/support surfaces:** admin biller list/get/enable, promotions list/update, audit-log read, daily totals, reconciliation job list/detail, admin/support user lists and staff creation, agent customer lookup with masked phone, support payments list.
- **OpenAPI contract lock:** generated spec is still 1.0.0, lacks `x-required-roles`, and still maps `BillerSecret` to `x-topupnet-signature`; the 1.1.0 file in `apps/web` is not the API contract test source.
- **Legacy wire/behavior drift:** TopUpNet callback still uses HMAC `x-topupnet-signature` and its legacy response/dedup shape; inquiry quotes are still stateless with no TTL/ownership/one-time-use; top-up replay still lacks the `Idempotency-Replayed` header and spec error-code alignment.
- **Response drift not covered by T11–T21:** admin billers/services/fees/promotions/settings still return internal snapshot shapes or lack spec mappings in places; these are detailed in the baseline sections below.

### Recommended next work (in order)

1. **Refund-request workflow:** add the request model, customer create/list, support list/approve/reject routes and tests.
2. **Admin/support APIs:** add the 19 missing operations above, starting with admin/support user lists, agent customer lookup and support payments list.
3. **OpenAPI 1.1.0 lock:** set Swagger info to 1.1.0, export `x-required-roles`, align `BillerSecret`, and point contract tests at the 1.1.0 target.
4. **Remaining drift:** align TopUpNet callback wire contract, admin response mappers, inquiry persistence/TTL if required by the contract, and top-up replay headers/error codes.
5. **Final gates:** full `pnpm --filter api test`, full `test:e2e`, lint, web build and clean-checkout verification.

---

## 0. Scope and verified baseline

This report compares the **supplied 1.1.0 contract** with the routes and
payloads the API actually serves. It covers:

1. endpoint presence and role protection;
2. request/response shape drift;
3. cross-cutting HTTP conventions (IDs, errors, idempotency, pagination);
4. missing domain capabilities the contract requires;
5. the data-model and wiring changes those capabilities need;
6. a phased, speed-optimized completion plan.

Baseline verified on this checkout:

| Gate | Result |
| --- | --- |
| `pnpm --filter api test` (after building `@repo/contracts`) | **74 files, 659 passed, 13 skipped** |
| `pnpm --filter api lint` (after contracts build) | **0 warnings** |
| `tsc -p tsconfig.build.json --noEmit` | **pass** |
| `test/app.e2e-spec.ts` | **4/4 passed** |
| Full `test:e2e` suite | **not completed in-session**; required as a release gate |
| Clean checkout `api test` | **12 suites fail**: `Failed to resolve entry for package "@repo/contracts"` because `pretest` builds only `@repo/shared-kernel` |

Known repo-hygiene gaps that affect this plan:

- `apps/api` has no `check-types` script, so root `pnpm check-types` never
  type-checks the API;
- `apps/api/README.md` is still the Nest starter text;
- Swagger (`src/common/swagger/swagger.ts`) reports `1.0.0`, has no
  `x-required-roles` metadata and no `BillerSecret` security scheme;
- there is no request-ID middleware and no response-ID header;
- CORS is hardcoded to `http://localhost:5173` in `src/main.ts`, while the web
  Docker/README path expects `http://localhost:8080`.

---

## 1. Executive summary

- **Coverage: 21 of 52 spec operations are implemented (40%). 31 are absent.**
- **Two extra operations exist outside the contract**:
  `POST /v1/admin/services/{id}/input-fields` and
  `PATCH /v1/admin/input-fields/{id}`.
- **Only 7 implemented routes are close to contract-compatible**:
  register, login, `auth/me`, wallet balance, admin verification, support
  payment lookup (shape only — notifications stay empty until delivery is
  persisted) and health. The other 14 have body, response, role or semantic
  drift.
- **The money path is not wired.** Adapters, holds, fraud, limits,
  idempotency, outbox, payment aggregate and `BillerOutcomeHandler` exist, but
  there is **no inquiry, no payment creation, no list, no agent payment and no
  refund flow**. `BILLER_ADAPTER_FACTORY` and
  `WalletHoldPort.holdFunds` have no production caller.
- **Only one outcome source is active** (TopUpNet callback, and its wire format
  does not match 1.1.0). `PaymentTrigger.BILLER_TIMEOUT` is never emitted, so
  `UNKNOWN` is unreachable; there is no re-query worker.
- **Global conventions are missing on every endpoint:** `X-Request-Id` /
  `requestId`, the 1.1.0 error body, 422 request validation, 1.1.0 error codes,
  `Idempotency-Replayed`, and shared pagination.
- **Two P0 boundary violations remain:** the TopUpNet callback lives in
  `payments`, and per-biller settlement adapters/URLs live in
  `reconciliation`. Both must move to `biller-integration` before feature work.

### What already exists and should be reused

| Capability | Location |
| --- | --- |
| Provider adapters + factory (ElectroCo, AquaCo, TopUpNet, NetCo) | `src/modules/biller-integration/` |
| Wallet hold / capture / release ledger | `src/modules/wallets/wallet-ledger/` |
| Payment aggregate, transition table, history, optimistic version | `src/modules/payments/domain/`, `infrastructure/` |
| Idempotency service/store | `src/modules/payments/application/idempotency*` |
| Outcome gauntlet (settlement, audit, outbox) | `src/modules/payments/application/biller-outcome.handler.ts` |
| Fraud checks | `src/modules/fraud/application/` |
| Limits provider (currently config-backed) | `src/modules/settings/` |
| Fee resolver + promotions | `src/modules/fees/` |
| Notifications schema, repository, templates, stub channels | `src/modules/notifications/` |
| Audit table and writer | `src/modules/audit/` |
| Settlement-file ingestion | `src/modules/reconciliation/` |
| Outbox writer / read ports | `src/modules/outbox/` |

---

## 2. Endpoint gap matrix (all 52 operations)

Status legend:

- ✅ implemented and essentially contract-compatible
- ⚠️ route exists, but request/response/security/semantics drift
- ❌ missing
- ➕ API route not in the contract (listed after the table)

Roles are the spec's `x-required-roles`.

| # | Method & path | Spec roles | Status | Evidence / gap |
| --- | --- | --- | --- | --- |
| 1 | `POST /v1/auth/register` | public | ✅ | `accounts/api/registration.controller.ts`; body and `AuthResponse` match. |
| 2 | `POST /v1/auth/login` | public | ✅ | `accounts/api/login.controller.ts`; 200 + `AuthResponse`. |
| 3 | `GET /v1/auth/me` | all | ✅ | `accounts/api/current-account.controller.ts`; `{user, limits}` matches `CurrentAccountResponse`. |
| 4 | `GET /v1/wallet` | customer, agent | ✅ | `wallets/api/wallet.controller.ts`; matches `Wallet`. |
| 5 | `GET /v1/wallet/transactions` | customer, agent | ⚠️ | Envelope matches. Item drift: API emits `status:"posted"`, `reason`, extra `transactionId`, non-spec `type:"fee"`, and no `paymentReference`; spec requires `status: pending\|completed\|failed`, `direction`, `currency`, `description`, optional `paymentReference`. |
| 6 | `POST /v1/wallet/top-ups` | customer, agent | ⚠️ | Card always rejected (`TOPUP_PROVIDER_NOT_CONFIGURED`); `agent_cash` requires agent role and `customerId`, so a customer cannot top up at all. Response omits `method` and adds `currency`. Replay returns 201 without `Idempotency-Replayed`. Error code `TOPUP_IDEMPOTENCY_KEY_REUSED` is not in `ErrorCode`. |
| 7 | `POST /v1/admin/users/{id}/verification` | admin | ✅ | `accounts/api/verification.controller.ts`; `User` shape matches. Accepts optional `reason` beyond the spec body. |
| 8 | `GET /v1/billers` | customer, agent | ⚠️ | Returns `{data}` but items omit `description`. Admin gets 403 (correct per spec). |
| 9 | `GET /v1/billers/{code}` | customer, agent | ⚠️ | Services omit `code` and `amountMode`; biller omits `description`; input fields always `type:"string"` and only `validation.pattern` (spec allows `number`, `minLength`, `maxLength`). |
| 10 | `GET /v1/admin/billers` | admin | ❌ | No controller. Admin cannot see disabled billers. |
| 11 | `POST /v1/admin/billers` | admin | ⚠️ | Requires `protocol` (not in spec); rejects `description`/`isActive`; response is the internal snapshot (`protocol`, timestamps, no `description`). |
| 12 | `GET /v1/admin/billers/{id}` | admin | ❌ | No controller. |
| 13 | `PATCH /v1/admin/billers/{id}` | admin | ⚠️ | Cannot change `description`; response drift as #11. |
| 14 | `POST /v1/admin/billers/{id}/disable` | admin | ⚠️ | Works (200), but returns the internal snapshot. |
| 15 | `POST /v1/admin/billers/{id}/services` | admin | ⚠️ | Body requires `category` and input fields shaped `{name,label,validationRegex,isRequired}`; spec requires `code`, `amountMode`, input fields shaped `{name,label,type,required,validation}`. Response leaks `billerId`, `category`, timestamps. |
| 16 | `PATCH /v1/admin/services/{id}` | admin | ⚠️ | Same body/response drift; no `code`/`amountMode`. |
| 17 | `POST /v1/payments/inquiries` | customer, agent | ❌ | No inquiry entity/table/use case/controller. Adapters already expose `inquire()`. |
| 18 | `POST /v1/payments` | customer, agent | ❌ | No creation controller/orchestrator. Adapter factory, holds, fraud, limits and idempotency are unwired. |
| 19 | `GET /v1/payments` | customer, agent | ❌ | `PaymentQueryPort` only has `findByReference`; no list/filter/pagination. |
| 20 | `GET /v1/payments/{reference}` | customer, agent | ⚠️ | Owner-scoped lookup works, but the owner payload includes `ledgerEntries`, `eventPublications` and `agentWalletId`; 1.1.0 moves those to `SupportPaymentDetail`. `service` is always `null` because the row has no `service_id`. |
| 21 | `POST /v1/agent/payments` | agent | ❌ | No controller/orchestrator; no customer lookup or commission credit flow. |
| 22 | `GET /v1/support/payments/{reference}` | support | ✅ | `payments/api/support-payment-query.controller.ts`; returns the support superset. `notifications` is always empty until delivery is persisted. |
| 23 | `POST /v1/payments/{reference}/refund-requests` | customer | ❌ | No refund model/table/use case/route. |
| 24 | `POST /v1/support/refund-requests/{id}/approve` | support | ❌ | No route. |
| 25 | `POST /v1/callbacks/topupnet` | biller (`BillerSecret`) | ⚠️ | Incompatible wire contract: HMAC `x-topupnet-signature` instead of `X-Biller-Secret`; body `{event:"topup.completed", topup_id, status:"SUCCESS"\|"FAILED", amount, timestamp, failure_code}` instead of `{eventId, reference, status:"success"\|"failed", billerTransactionId, failureCode, failureReason, occurredAt}`; response `{accepted, duplicate}` instead of `{received}`; dedup key is `(biller, topup_id, status)` instead of event identity. Misplaced in `payments` (P0 boundary). |
| 26 | `GET /v1/admin/fee-rules` | admin | ⚠️ | Returns a bare array of internal `FeePolicyView` (`billerId`, `category`, uppercase `type`, nested `config`) instead of `{data: FeeRule[]}` with `billerCode`/`serviceCode`, lowercase type and flat fields. |
| 27 | `PUT /v1/admin/fee-rules/{id}` | admin | ⚠️ | Accepts a spec-like body but stores/returns the internal nested config; `percentage` is a JSON number while 1.1.0 defines `Percentage` as a decimal string. |
| 28 | `GET /v1/admin/promotions` | admin | ❌ | No list route. |
| 29 | `POST /v1/admin/promotions` | admin | ⚠️ | Returns `{billerId,startDate,endDate,isActive}` instead of `{billerCode,startsAt,endsAt,isActive}`; no `{data}` wrapper for lists. |
| 30 | `PUT /v1/admin/settings/{key}` | admin | ❌ | No settings table/route; limits are static config. |
| 31 | `POST /v1/support/users/{id}/block` | support | ❌ | Account repository has no status update; no use case/route. |
| 32 | `POST /v1/support/users/{id}/unblock` | support | ❌ | Same. |
| 33 | `GET /v1/notifications` | customer | ❌ | Notifications repository has no recipient list query; no controller. |
| 34 | `POST /v1/admin/reconciliation/run` | admin | ❌ | Module only ingests settlement files; no job model or matcher. |
| 35 | `GET /v1/support/reconciliation/items` | support | ❌ | Existing `reconciliation_items` are raw settled rows (`PAID`/`REFUSED`), not difference records. |
| 36 | `PATCH /v1/support/reconciliation/items/{id}` | support | ❌ | No review workflow. |
| 37 | `GET /v1/admin/audit-log` | admin | ❌ | Audit table and indexes exist; no read port/route. |
| 38 | `GET /v1/admin/reports/daily-totals` | admin | ❌ | No aggregation query/route. |
| 39 | `GET /v1/agent/customers/lookup` | agent | ❌ | No exact-match lookup or masked-phone projection. |
| 40 | `GET /v1/admin/users` | admin | ❌ | Account repo has no paginated list/filter. |
| 41 | `POST /v1/admin/users` | admin | ❌ | Only customer self-registration; no staff creation. |
| 42 | `GET /v1/support/users` | support | ❌ | No search/list route. |
| 43 | `GET /v1/support/payments` | support | ❌ | No list route/filters. |
| 44 | `GET /v1/refund-requests` | customer | ❌ | No refund model. |
| 45 | `GET /v1/support/refund-requests` | support | ❌ | No refund model. |
| 46 | `POST /v1/support/refund-requests/{id}/reject` | support | ❌ | No refund model. |
| 47 | `POST /v1/admin/billers/{id}/enable` | admin | ❌ | Domain has `enable()`, but no route; only `PATCH {isActive:true}`. |
| 48 | `PATCH /v1/admin/promotions/{id}` | admin | ❌ | No update use case/route. |
| 49 | `GET /v1/admin/settings` | admin | ❌ | No settings store/route. |
| 50 | `GET /v1/admin/reconciliation/jobs` | admin | ❌ | No job model/list. |
| 51 | `GET /v1/admin/reconciliation/jobs/{id}` | admin | ❌ | No job model/detail. |
| 52 | `GET /health` | public | ✅ | `common/health/health.controller.ts`; 200 healthy / 503 with checks. |

### Extra operations not in 1.1.0

| Method & path | Evidence | Recommendation |
| --- | --- | --- |
| `POST /v1/admin/services/{id}/input-fields` | `biller-catalog/api/biller-catalog-admin.controller.ts` | Keep as a documented extension, or fold into `PATCH /v1/admin/services/{id}` (`inputFields` replacement, as the spec models it). |
| `PATCH /v1/admin/input-fields/{id}` | same | Same decision. Add whichever survives to the exported spec and contract tests. |
| `GET /docs`, `GET /docs-json` | `common/swagger/swagger.ts` | Tooling only; exclude from domain coverage. |

---

## 3. Cross-cutting gaps (affect every endpoint)

| Convention (1.1.0) | Current API | Impact |
| --- | --- | --- |
| Error body `{code, message, details?, timestamp, requestId}` | `GlobalExceptionFilter` emits `{statusCode, code, message, timestamp, path, errors?, details?}` | Extra `statusCode`/`path`, no `requestId`; clients cannot correlate requests. |
| Every response carries `X-Request-Id` equal to `requestId` | No middleware/header anywhere | The web already sends `X-Request-Id`; nothing echoes or logs it on the response. |
| Request validation → **422**, code `VALIDATION_ERROR` | Global `ValidationPipe` and `StandardSchemaValidationPipe` return **400** by default | Status mismatch on every invalid write. `DomainValidationError` already maps VALIDATION → 422, so the codebase is inconsistent. |
| Error codes from `ErrorCode` / `PaymentRejectionCode` / `PaymentFailureCode` | Domain codes are arbitrary strings (`TOPUP_PROVIDER_NOT_CONFIGURED`, `CATALOG_*`, `TOPUP_IDEMPOTENCY_KEY_REUSED`, …) | Clients map messages by code; spec codes such as `RESOURCE_NOT_FOUND`, `IDENTIFIER_TAKEN`, `IDEMPOTENCY_KEY_REUSED`, `REQUEST_IN_PROGRESS`, `REFUND_NOT_ALLOWED`, `BILLER_UNAVAILABLE`, `INTERNAL_ERROR` are not used consistently. |
| Idempotency on `POST /v1/payments`, `/v1/agent/payments`, `/v1/wallet/top-ups`; `Idempotency-Replayed: true` on replay; 409 for key reuse / in progress | Only top-ups read `Idempotency-Key`; replay returns 201 with no header; no in-progress semantics exposed | Replays are indistinguishable from first writes; payment endpoints have no idempotency at all. |
| Pagination `page` (1+) + `limit` (1..100, default 20), body `{data, pagination}` | Only `GET /v1/wallet/transactions` | Every new list endpoint will otherwise invent its own shape. |
| Roles declared in the exported spec as `x-required-roles` | Swagger has no role metadata; spec is hand-written | Clients cannot generate auth expectations; contract tests cannot assert roles. |
| Money and percentages are decimal strings | Money is a string; fee `percentage` is a JS number (`fees.schemas.ts`, `FeePolicyView`) | Spec `Percentage` is a string; changing later breaks the web fee form. |
| Callback auth `BillerSecret` (`X-Biller-Secret`) | HMAC `x-topupnet-signature` over raw body | Different auth and replay model. |

Additional gaps:

- **CORS** is hardcoded in `src/main.ts`; needs config validation.
- **`apps/api` has no `check-types` script** and no `pretest` build of
  `@repo/contracts`; a clean checkout fails 12 suites.
- **Role enforcement** uses `@Roles(...)` from `common/auth`, but the generated
  spec does not describe it.
- **Response timestamps** are `Date` objects serialized by Nest; the spec uses
  ISO `date-time`. This works today but should be asserted in contract tests.

---

## 4. Domain-by-domain gap detail

### 4.1 Authentication and accounts

Implemented: register, login, `me`, admin verification. Account view is
`AccountView` (`id, role, name, email, phone, status, verificationLevel,
createdAt`) and matches `User`.

Missing:

- paginated account list/filter for admin and support (`q`, `role`, `status`);
- staff account creation (`role: agent|support|admin`, 201, 409 on conflict);
- agent customer lookup with **masked phone** and exact identifier match;
- account block/unblock with reason + audit;
- repository methods for list/search/status update/masked projection
  (`DrizzleAccountRepository` only finds by id/identifier).
- Once blocking exists, decide whether an already-issued JWT for a blocked
  account still works. `AUTHENTICATED_USER_RESOLVER` is the hook; the spec says
  blocked users must fail.

### 4.2 Wallet and top-ups

- `WalletTransaction` projection: map ledger entry types to the five spec
  types (`top_up`, `payment`, `refund`, `commission`, `adjustment`), replace
  `reason` with `description`, add `paymentReference`, and use the spec
  `status` vocabulary (`pending|completed|failed`). Do **not** expose `fee` as
  a wallet transaction type; fee income belongs to the platform wallet.
- `TopUp` response must include `method`; drop non-spec `currency` or add it to
  the contract.
- Card top-up is rejected by design until a provider exists. The spec says
  customers top up by card. The fastest correct behavior is an explicit 422
  provider-unavailable code while `agent_cash` stays exact; a real provider is
  a separate feature.
- Customers currently cannot top up at all (agent-only `agent_cash`). At
  minimum, return a spec-compatible rejection and keep the UI honest; ideally
  make card work behind a mock provider.
- Idempotency: wire the shared helper and return `Idempotency-Replayed`.
- `topUpSchema` is `strictObject`, but it accepts non-spec `reason` and
  `cardToken`; align with `TopUpRequest`.

### 4.3 Biller catalog

- **Public read drift:** `Biller` lacks `description`; `BillerService` lacks
  `code` and `amountMode`; `InputField.type` is always `"string"` and
  `validation` only carries `pattern`.
- **Admin write drift:** create requires `protocol` and rejects `description`;
  service create requires `category` and accepts only the internal
  `{name,label,validationRegex,isRequired}` field shape. Responses are raw
  snapshots with `protocol`, `billerId`, `category` and timestamps.
- **Missing routes:** admin list (`status=active|inactive|all`, pagination),
  get by id, enable.
- **Extra routes:** input-field add/edit are outside the spec. Choose one:
  keep them as documented extensions, or route all edits through the service
  `PATCH` (`inputFields` replacement).
- **Model choice:** keep `protocol`/`category` internal. Derive protocol from
  adapter registration or store it, but never expose it.
- **Migration:** add `description` to billers, `code` and `amount_mode` to
  services, and map the input-field model to the spec (`type`, `required`,
  `validation`). Backfill `code` from a stable slug or service name.

### 4.4 Payments (largest gap)

Existing building blocks: `BillerAdapterFactory` (4 adapters),
`WALLET_HOLD_PORT`, `IdempotencyService`, `DrizzlePaymentRepository.create`,
`BillerOutcomeHandler`, fraud use cases, fee resolver, limits provider, outbox,
audit.

Missing:

1. **Inquiry**
   - no inquiry entity/table/TTL/ownership/one-time-use tracking;
   - no use case combining active-service lookup, input validation, amount
     mode (`fixed`/`open` + min/max), fee calculation, adapter `inquire()`,
     mapping of `FOUND`/`NOT_FOUND`/`NOT_SUPPORTED`/`UNAVAILABLE` to
     200/422/502, and persistence of the bill amount/reference/expiry.
2. **Payment creation**
   - no controller/orchestrator and no `Idempotency-Key` requirement;
   - no inquiry validation (ownership, expiry, unused);
   - no fraud block/velocity or daily/single limits call;
   - no `holdFunds` before the biller call;
   - no adapter `pay()` invocation or mapping of
     `PAID`/`ACCEPTED_PENDING`/`REFUSED`/`TIMEOUT` to
     `COMPLETED`/`SENT_TO_BILLER`/`FAILED`/`UNKNOWN`;
   - no `PaymentError` 422 payload with `code` + `payment`;
   - no 200 vs 202 decision;
   - response projection lacks `billerCode`, `serviceCode`, `currency`,
     `failureCode`.
3. **Timeout and re-query**
   - `BILLER_TIMEOUT` is defined but never emitted; `BillerOutcomeHandler`
     ignores `outcome.status === 'UNKNOWN'`;
   - no background/on-demand `queryStatus()` for `UNKNOWN`/`SENT_TO_BILLER`;
   - no convergence of later confirmations except the TopUpNet callback and
     NetCo batch paths.
4. **Listing and owner projection**
   - no `GET /v1/payments`: need scope filter (customer → `customerId`,
     agent → `agentId`), `status`, newest-first pagination and an index;
   - owner detail must stop returning ledger/outbox/agent-wallet internals.
5. **Agent flows**
   - no `GET /v1/agent/customers/lookup` (exact match, masked phone,
     verification/status);
   - no `POST /v1/agent/payments`: `customerId` in body, customer wallet
     debit, agent commission credit on completion, 404 for unknown customer,
     idempotency.
6. **Refunds**
   - no refund table/domain/states (`pending|approved|rejected`), amount,
     reviewer fields, review notes;
   - no customer create/list, support list/approve/reject;
   - no rules (own `COMPLETED` payment only; one open request → 409);
   - approval must post the refund ledger entry and move the payment to
     `REFUNDED` with audit + outbox.

### 4.5 Fees and promotions

- `GET /v1/admin/fee-rules` must return `{data: FeeRule[]}` with
  `billerCode`/`serviceCode`, lowercase `type`, flat
  `fixedAmount`/`percentage` (string)/`minimumFee`/`tiers`. Today it returns a
  bare array of internal policies with `billerId`/`category`/nested `config`.
- `PUT /v1/admin/fee-rules/{id}` must validate `Percentage` as a decimal
  string and return the mapped rule.
- Promotions need `GET` (paginated) and `PATCH`; the response must use
  `billerCode`, `startsAt`, `endsAt`. Creation currently returns internal
  `billerId`/`startDate`/`endDate`.
- Decide how a fee rule resolves its `serviceCode`: store an explicit
  service/biller scope or derive it. `category` is not a service.

### 4.6 Settings

- `settings` only exposes a `LimitsProvider` backed by typed config with a
  TODO. The spec requires:
  - `GET /v1/admin/settings` → `SettingList`;
  - `PUT /v1/admin/settings/{key}` → `Setting` (`value` union
    string/number/integer/boolean, `type`, `description`, `updatedAt`,
    `updatedBy`).
- Need a settings table, a typed registry/validator, audit on update, and a
  DB-backed `LimitsProvider` so `GET /v1/auth/me` reflects runtime edits.

### 4.7 Support, admin, reporting, audit

- **Support users:** list/search (`q` required, ≥3 chars) + status filter,
  block/unblock with reason, audit and blocked-token behavior.
- **Support payments:** paginated list filtered by `customerId`, `status`,
  `from`, `to`, newest first. Reuse the same query port as the owner list.
- **Support refunds:** queue list (default `pending`) + approve/reject.
- **Admin users:** list/filter + staff creation (201, 409 conflicts).
- **Admin billers:** list with `status` filter, get, enable; align all
  create/update/disable responses with `Biller`.
- **Daily report:** `GET /v1/admin/reports/daily-totals?date=` →
  `DailyReport` with counts, amounts, fees, commissions and
  `billerBreakdown`. Needs module-boundary-safe SQL aggregation.
- **Audit log:** read port + `GET /v1/admin/audit-log` with
  `actorId`/`action`/`from`/`to`, pagination, and mapping
  `entityType`/`entityId`/`details` → `resourceType`/`resourceId`/`metadata`.

### 4.8 Notifications

- Schema, repository, templates and stub channels exist, but:
  - no outbox consumer/dispatch loop writes `notifications` and attempts;
  - no paginated `listByRecipient`;
  - no `GET /v1/notifications`;
  - `GetPaymentByReferenceService` always returns `notifications: []`.
- Need idempotent delivery per `(messageId, channel)` (unique index exists),
  retry/attempt status, list endpoint scoped to the caller, and a payment-detail
  notification join.

### 4.9 Reconciliation

Current state is **settlement-file ingestion only**:

- `reconciliation.settlement_files` + `reconciliation_items` store raw rows
  from four biller CSVs (`status PAID|REFUSED`) via a polling worker.
- The spec requires:
  - a `ReconciliationJob` model (`businessDate`, `queued|processing|completed|failed`,
    counters, `completedAt`, `errorMessage`) and admin run/list/detail;
  - a matcher comparing completed PayLink payments per date/biller against
    normalized settled rows, producing `missing_in_biller`,
    `missing_in_paylink`, `amount_mismatch`, `status_mismatch` with both
    amounts;
  - support item list/patch (`reviewed|resolved`, notes, reviewer);
  - convergence of confirmed differences into `BillerOutcomeHandler` where
    appropriate.
- Keep raw settlement rows separate from difference records (new table or
  discriminator + columns).
- Per-biller CSV knowledge currently lives in
  `reconciliation/infrastructure/settlement-adapters.ts`; that is a P0
  boundary violation and moves to `biller-integration`.

### 4.10 Callback contract (TopUpNet)

| Aspect | Current | 1.1.0 |
| --- | --- | --- |
| Auth | `x-topupnet-signature: sha256=<hmac(raw body)>` | `BillerSecret` API key header `X-Biller-Secret` |
| Body | `event:"topup.completed"`, `topup_id`, `status:"SUCCESS"\|"FAILED"`, `amount`, `timestamp`, `failure_code?` | `eventId`, `reference`, `status:"success"\|"failed"`, `billerTransactionId?`, `failureCode?`, `failureReason?`, `occurredAt?` |
| Response | `{accepted: true, duplicate: boolean}` | `{received: true}` |
| Dedup | `(billerCode, topup_id, status)` | event-driven identity (`eventId`), tolerate retries |
| Placement | `payments/api` + `payments/application`, hardcoded `'TOPUPNET'` | `biller-integration` owns route/auth/wire parsing; `payments` owns reference resolution and outcome application |

With the new schema the callback has no `amount`; validation must rely on the
biller transaction identity (or optional amount when present) rather than the
old amount check. Keep `BillerOutcomeHandler` as the only settlement path.

### 4.11 Architecture prerequisite (P0, before features)

From the [refactor plan](./refactor-plan.md):

- move the TopUpNet callback into `biller-integration` (W1);
- move settlement sources/URLs into `biller-integration` (W2);
- fix defects B-01..B-13 (tooling, callback status semantics, notification
  types, idempotency schema placement, agent top-up lookup, docs, lint);
- add an architecture rule forbidding provider-specific tokens/classes outside
  `biller-integration`. The current test in
  `test/architecture-boundaries.spec.ts` cannot catch the callback leak because
  `payments` never imports `biller-integration`.

Do not start feature phases before Phase 1 passes.

---

## 5. Data-model changes required (migrations)

| Module | Change | Needed by |
| --- | --- | --- |
| `payments` | add `service_id`, `currency` (or derive consistently), `failure_code`; index `(customer_id, created_at desc)` and `(agent_id, created_at desc)` | inquiry/create/list/detail/refunds |
| `payments` (new) | `inquiries` (id, customer/agent, biller/service, inputs jsonb, amount mode, bill amount/fee/total, reference, status, expires_at, used_at) | inquiry |
| `payments` (new) | `refund_requests` (id, payment_id, customer_id, reason, amount, status, reviewer, notes, reviewed_at) | refunds |
| `payments`/`reconciliation` (new) | `reconciliation_jobs`, difference items or extended `reconciliation_items` | recon |
| `catalog` | `billers.description`; `biller_services.code`, `amount_mode`; input-field `type`/`validation` mapping or new columns | catalog contract |
| `settings` (new) | `settings` (key, value jsonb, type, description, updated_at, updated_by) | settings |
| `accounts` | status update support (column exists) + list/search indexes (email, phone, identifier, role/status) | users/support |
| `notifications` | recipient list index (`recipient_id, created_at desc`) | notifications list |
| `audit` | read indexes for `(actor_id, created_at)`, `(action, created_at)` | audit log |
| `fees` | percentage as string on the wire; optional service scoping on fee rules | fees/promotions |

---

## 6. Phased completion plan (speed-optimized)

Effort: **S** ≈ 0.5–1 day, **M** ≈ 2–3 days, **L** ≈ 4–5 days for one engineer
familiar with this repo. Phase 0 and Phase 1 are serial gates; after that,
tracks A/B/C/D are mostly disjoint and can run in parallel.

### Phase 0 — Contract lock and HTTP foundations (critical path)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **0.1 Source of truth** | Replace stale `docs/openapi.yaml` / `apps/web/openapi/openapi.json` with the supplied 1.1.0 export; version Swagger `1.1.0`; add `x-required-roles` and `BillerSecret`; annotate/remove extra routes. | S | One committed 1.1.0 artifact; `/docs-json` matches method/path/role coverage in a contract test. |
| **0.2 Request ID + error envelope** | Middleware accepting/generating `X-Request-Id`, setting it on the response and attaching it to request/logs; rewrite `GlobalExceptionFilter` to `{code,message,details?,timestamp,requestId}`; map validation to 422; centralize spec error codes. | M | Every response has `X-Request-Id`; error schema tests pass for 400/401/403/404/409/422/500; known domain errors map to spec codes. |
| **0.3 Pagination + idempotency primitives** | Shared page/limit schema + `{data,pagination}` builder; idempotency interceptor exposing `Idempotency-Key`, request hash, `IDEMPOTENCY_KEY_REUSED`/`REQUEST_IN_PROGRESS`, and `Idempotency-Replayed: true`; wire top-ups. | M | Top-up replay returns the original body + header; tests for missing/duplicate/mismatched/concurrent keys. |
| **0.4 Build hygiene** | Build `@repo/contracts` in `pretest`/`pretest:e2e`/`prelint`; add `check-types`; replace the Nest starter README; CORS from validated config. | S | Clean-checkout `test` passes; documented commands work. |

### Phase 1 — P0 boundary + defect refactor (no new features)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **1.1 TopUpNet callback → `biller-integration`** | Adapter owns route/auth/wire schema/parsing; `payments` keeps reference resolution, amount/outcome application, dedup, settlement, audit/outbox. No import cycle. | M | Callback + duplicate tests pass at the new location; provider-token architecture rule added; outcome path unchanged. |
| **1.2 Settlement adapters → `biller-integration`** | Expose a normalized settlement-file source port; `reconciliation` ingests/matches normalized rows only. | M | Boundary tests pass; settlement ingestion e2e green. |
| **1.3 Close B-01..B-13** | Apply the refactor plan fixes; remove/mark dead ports. | L | Unit suite + boundaries + focused e2e green; 0 lint warnings. |

**Gate:** do not start Phase 2 until Phase 1 exits.

### Phase 2 — Payment money path (Track A, highest business priority)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **2.1 Inquiry core** | Inquiry table/aggregate; input validation; amount mode; fee resolver; adapter `inquire()`; `POST /v1/payments/inquiries` with 200/422/502; ownership/one-time use. | L | Inquiry tests for fixed/open services, expired/used inquiry, unavailable biller. |
| **2.2 Payment schema evolution** | Add `service_id`, `currency`, `failure_code`; list indexes; update domain/repository/mappers; migration. | M | Existing outcome tests pass; detail exposes `failureCode`; list queries use indexes. |
| **2.3 Creation orchestrator** | `POST /v1/payments`: idempotency, inquiry checks, fraud/limits, `holdFunds`, transitions, adapter `pay()`, `BillerOutcomeHandler`, `PaymentError` 422, 200/202. | L | End-to-end success/refusal/timeout/rejection/idempotent-replay tests. |
| **2.4 Timeout + re-query** | Emit `BILLER_TIMEOUT` → `UNKNOWN`; background/on-demand `queryStatus()`; converge through `BillerOutcomeHandler`. | M | Timeout leaves hold intact; later confirmation/refusal completes exactly once. |
| **2.5 Listing + projection cleanup** | `GET /v1/payments` (scope, status, page/limit, newest first); owner detail matches `PaymentDetail` (no internals). | M | Owner/agent/support visibility matrix tests; pagination tests. |
| **2.6 Agent flow** | `GET /v1/agent/customers/lookup` (masked phone) and `POST /v1/agent/payments` (customer debit, commission credit on completion), idempotency, 404/422/409. | L | Agent e2e: customer debited, agent commission credited, phone masked. |

### Phase 3 — Refunds and notifications (Track C; after 2.3)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **3.1 Refund workflow** | Refund table/domain; customer create/list; support list/approve/reject; own-COMPLETED rule; one open request → 409; approval posts refund ledger + `REFUNDED` + audit/outbox. | L | Eligibility, duplicate, approve/reject, ledger/status convergence, audit tests. |
| **3.2 Notification dispatch + list** | Outbox consumer → templates/channels → notifications/attempts (idempotent per message+channel); `listByRecipient`; `GET /v1/notifications`; populate payment notifications. | L | Event produces rows; list scoped/paginated; retry/attempt tests. |

### Phase 4 — Catalog, users, settings, fees (Track B; parallel after Phase 0)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **4.1 Catalog contract migration** | `description`, service `code`/`amountMode`, input-field HTTP model; decide extra routes; migration/backfill; public/admin mappers. | L | Public biller list/detail matches 1.1.0; pay flow can select a service by code. |
| **4.2 Admin biller endpoints** | List (status filter, pagination), get, enable; align create/update/disable responses with `Biller`. | M | Disabled billers visible; enable works; create accepts description. |
| **4.3 Users (admin + support)** | Account list/search/status update; `GET/POST /v1/admin/users`; `GET /v1/support/users`; block/unblock with reason, audit, token behavior. | L | Role matrix, search, conflict and block tests; audit rows. |
| **4.4 Support payments list** | `GET /v1/support/payments` filters + pagination, newest first. | S | Filter and page metadata tests. |
| **4.5 Settings store** | Settings table + typed registry; `GET /v1/admin/settings`, `PUT /v1/admin/settings/{key}`; DB-backed limits; audit. | M | `/auth/me` limits reflect edits; invalid types → 422. |
| **4.6 Fees + promotions** | Map fee rules to `FeeRule` + `{data}`; percentage as string; promotions list/create/update with `Promotion` shape and pagination. | M | Contract fixture tests for all fee strategies and promotions. |

### Phase 5 — Reconciliation, audit, reporting (Track D; parallel)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **5.1 Matcher + jobs** | Job table/status/counters; matcher vs normalized rows; four difference types; admin run/list/detail; support list/patch; outcome convergence. | L | All difference types tested; rerun idempotent; counters/status correct. |
| **5.2 Audit log query** | Read port + `GET /v1/admin/audit-log` filters/pagination mapped to `AuditLog`. | S | Filter/pagination tests; table stays append-only. |
| **5.3 Daily totals** | Aggregate + `GET /v1/admin/reports/daily-totals?date=` incl. `billerBreakdown`; timezone/business-date tests. | M | Totals reconcile with seeded payments/fees/commissions. |

### Phase 6 — Parity gate and release

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **6.1 Contract suite** | For all 52 operations: existence, 401/403 roles, valid/invalid bodies, response schema, status codes, `X-Request-Id`, `Idempotency-Replayed`, pagination, error envelope. | M | 52 operations covered in CI. |
| **6.2 E2E with mock billers** | Postgres + RabbitMQ + mock billers: auth → inquiry → pay (sync/async/timeout) → callback/requery → refund; agent pay; reconciliation; notifications. | M | Green in local compose/CI. |
| **6.3 Docs + cleanup** | Regenerate spec, update API README/env, remove stale docs, verify clean checkout. | S | Documented commands pass from scratch. |

---

## 7. Critical path and parallelization

```text
Week 1  Phase 0 (0.1–0.4) + Phase 1 (1.1–1.3)
Week 2  Phase 2.1–2.3 (money path core)     ||  Phase 4.1–4.2 (catalog/admin billers)
Week 3  Phase 2.4–2.6 (requery/list/agent)  ||  Phase 4.3–4.6 (users/support/settings/fees)
Week 4  Phase 3.1–3.2 (refunds/notifications) || Phase 5.1–5.3 (recon/audit/report)
Week 5  Phase 6 (contract suite, e2e, release)
```

Dependencies:

- 2.3 needs 2.1 + 2.2.
- 2.4 needs 2.3 (hold and outcome path).
- 2.6 needs 2.3.
- 3.1 needs 2.3; 3.2 needs the outbox events emitted by 2.3.
- 5.1 needs normalized settlement sources from 1.2 and payment reference data
  from 2.2.
- Phase 6 needs all tracks.

Fastest split with 2–3 engineers: one on Track A (payments), one on Track B
(catalog/admin/support), one on Track C+D (refunds/notifications/recon/report)
after Phase 1. Phase 0 is one owner.

---

## 8. Test gates per phase

- **Phase 0:** contract snapshot test (all 52 ops and schemas), header/error
  fixture tests.
- **Phase 1:** unit suite, architecture-boundary suite, focused e2e.
- **Phase 2:** inquiry/payment orchestration tests with mock adapters; one
  timeout scenario; owner/agent/support projection matrix.
- **Phase 3:** refund state machine + notification retry/idempotency.
- **Phase 4:** catalog contract fixtures; role matrix; settings validation.
- **Phase 5:** matcher unit tests + daily aggregate reconciliation.
- **Phase 6:** full e2e and a clean-checkout gate.

Every phase keeps the current baseline green: 659 unit tests, 0 lint warnings,
typecheck, and the focused e2e.

---

## 9. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Contract drift returns because Swagger is hand-annotated | Generate the committed spec from the app and diff it in CI. |
| Money path gets a second settlement writer | Freeze `BillerOutcomeHandler` as the only settlement entry; test it directly. |
| Catalog migration breaks the web pay flow | Ship 4.1 before/with 2.1; keep `code` stable; contract tests on public detail. |
| Refund approval double-spends | Reuse the payment aggregate/version and ledger hold rules; unique open-refund constraint. |
| Reconciliation reruns duplicate items | Unique `(businessDate, billerCode, paymentReference, differenceType)`; idempotent job state. |
| Blocked accounts keep valid tokens | Resolve live account status in the auth resolver; test a blocked-token request. |
| Phase 0/1 pressure to start features early | Treat them as hard gates; the plan's Week 2+ work assumes a stable boundary. |

---

## 10. Definition of done

1. All 52 operations exist with the exact 1.1.0 method/path, roles, request and
   response schemas (or documented, versioned extensions).
2. Every response carries `X-Request-Id`; errors match `Error` and the
   `ErrorCode` vocabulary; validation returns 422.
3. Idempotent writes return `Idempotency-Replayed` and spec conflict codes.
4. Every list endpoint shares pagination and ordering rules.
5. The money path (inquiry → payment → outcome/timeout/requery → refund) runs
   end-to-end through `BillerOutcomeHandler` with no second writer.
6. Agent, support, admin and reporting surfaces from the spec work against the
   real database.
7. Contract suite + full e2e green in CI; clean checkout passes documented
   commands.
