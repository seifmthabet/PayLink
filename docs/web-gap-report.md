# Web Gap Report — `apps/web` vs supplied OpenAPI 1.1.0

**Date:** 2026-12-14  
**Target contract:** supplied PayLink OpenAPI `3.1.0`, info version **1.1.0**
(47 paths, **52 operations**, 65 schemas).  
**Codebase:** `apps/web` (Vite 8, React 19, TypeScript strict, React Router 7,
TanStack Query 5, `openapi-fetch`, MSW).  
**Related:** [API gap report](./api-gap-report.md) ·
[module and boundary review](./api-modules-report.md) ·
[refactor and bug-fix plan](./refactor-plan.md)

> **Contract source of truth.** `apps/web/openapi/openapi.json` is still
> **1.0.0** (35 paths / 36 operations / 49 schemas). It is missing 12 paths,
> 16 operations and 16 schemas that 1.1.0 adds. `pnpm codegen` runs before
> every test and build, so the stale file keeps regenerating stale types.
> Replacing it with the supplied 1.1.0 export is Phase W0 work.

---

## 0. Scope and verified baseline

This report compares the **supplied 1.1.0 contract** with what the web app
actually renders and calls. It covers:

1. route and screen coverage by role;
2. which spec operations the UI consumes, and where the call is missing or
   wrong;
3. request/response/type drift that breaks the UI against the real API;
4. missing screens for refunds, notifications, agent, support and admin work;
5. cross-cutting frontend conventions (errors, request IDs, idempotency,
   pagination, roles, mocks, tests);
6. a phased, speed-optimized completion plan.

Baseline verified on this checkout:

| Gate | Result |
| --- | --- |
| `pnpm --filter @paylink/web test` | **30 files / 137 tests passed** (green rerun; the suite has shown intermittent cross-file flakes — see §6.8) |
| `pnpm --filter @paylink/web lint` | **pass, 0 warnings** |
| `pnpm --filter @paylink/web build` | **pass** (`tsc --noEmit` + Vite) |
| Mock mode | **default**: `.env.example` sets `VITE_USE_MOCKS=true`; README demo uses it |
| Generated contract | **1.0.0**: 35 paths / 36 operations / 49 schemas |
| Real API mode | **not usable end-to-end** today; see §1 |
| Browser/e2e tests | **none committed**; demo script in `apps/web/PROGRESS.md` and `docs/web-demo.md` |
| API operations used by the web | **21 call sites / 20 unique operations**; of the 20, **5 match**, **9 drift**, **6 have no API route** |

The working tree already contains a large uncommitted web redesign (new
`Card`, `Table`, `Dialog`, `Badge`, `Breadcrumbs`, `Financial`, `Pagination`
components and CSS). This report describes the code on disk, not only the
committed baseline.

---

## 1. Executive summary

The web app is a polished, accessible **customer happy-path demo**. It is not
yet a client for the supplied contract.

- **Only nine product routes exist**: `/`, `/login`, `/register`, `/wallet`,
  `/pay`, `/payments`, `/payments/:reference`, `/support`, `/admin`
  (plus `/design`). There are no agent, refund, notification, user-management,
  promotion, settings, reconciliation or audit screens.
- **The customer money path is mock-only.** `/pay` calls
  `POST /v1/payments/inquiries` and `POST /v1/payments`, neither of which the
  API implements. `/payments` calls `GET /v1/payments`, also missing. The
  customer cannot complete a real payment.
- **`/admin` is broken against the real API.** It lists billers through the
  public `GET /v1/billers` (the API returns 403 for an admin), reads
  `GET /v1/admin/fee-rules` with a `{data}` envelope the API does not return,
  and calls `GET /v1/admin/reports/daily-totals`, which does not exist.
- **`/support` is half-broken.** Payment lookup works, but block/unblock call
  routes the API does not implement.
- **Service selection cannot work** against the real catalog: `BillerStep`
  keys services by `service.code`, and the API's service payload omits `code`
  and `amountMode`. Input fields also use the internal
  `validationRegex`/`isRequired` model, so the web's
  `validation`/`required` form logic silently degrades.
- **Types are stale.** Missing contracts include `SupportPaymentDetail`,
  `Setting`, `PromotionUpdateRequest`, `CustomerLookup`, `UserPage`,
  `RefundRequestPage`, `ReconciliationJobPage`, `AmountMode`, `Percentage`,
  the error-code enums and `PaymentFailureCode`.
- **Mocks hide the gaps.** MSW implements 20 endpoints and is more permissive
  than the API (admin may read the public biller list, card top-ups succeed,
  fee rules use `{data}`). A green mock demo is not evidence of integration.
- **The UI foundations are good and should be reused:** strict TypeScript,
  central money helpers, generated client, request-ID injection, idempotency
  keys, polling, role guards, loading/empty/error states, accessible tables,
  dialogs and focus management.

### What already exists and should be reused

| Capability | Location |
| --- | --- |
| Generated OpenAPI client and typed errors | `src/api/client.ts`, `src/api/errors.ts` |
| Auth/session, role guards, role home/nav | `src/features/auth/` |
| Money as decimal strings, BigInt minor units | `src/lib/money.ts` |
| Idempotency-key hooks | `src/lib/idempotency.ts` |
| Polling until final payment status | `src/features/payments/usePaymentPolling.ts` |
| Wallet balance/history/top-up | `src/features/wallet/` |
| Biller → service → details → review → outcome flow | `src/pages/PayPage.tsx`, `src/features/pay/` |
| Payment list/detail/timeline/status copy | `src/features/payments/` |
| Support payment detail and account actions | `src/features/support/` |
| Admin billers, fee rules, daily totals | `src/features/admin/` |
| Design system components and kitchen sink | `src/components/`, `src/pages/DesignPage.tsx`, `docs/design_system.md` |
| MSW infrastructure | `src/mocks/` |

---

## 2. Route and screen inventory

| Route | Allowed role(s) | State | API calls | Main gaps |
| --- | --- | --- | --- | --- |
| `/` | public | ✅ | none | Agent CTA goes to customer registration; no public contract requirement. |
| `/login` | anonymous | ✅ | `POST /v1/auth/login` | Deep-link restore can drop a customer link (see §6.5). |
| `/register` | anonymous | ✅ | `POST /v1/auth/register` | Customer-only by contract; no admin/staff creation UI. |
| `/wallet` | customer, agent | ⚠️ | `GET /v1/wallet`, `GET /v1/wallet/transactions`, `POST /v1/wallet/top-ups` | Customer sees an information card, not a card top-up; transaction projection drift; no payment links/filters. |
| `/pay` | customer, agent | ⚠️ mock-only | `GET /v1/billers`, `GET /v1/billers/{code}`, `POST /v1/payments/inquiries`, `POST /v1/payments` | Inquiry/payment routes absent in API; service `code`/`amountMode` absent; `TOPUPNET` hardcoded as the only top-up biller; 422 `PaymentError` loses the returned payment. |
| `/payments` | customer, agent | ⚠️ mock-only | `GET /v1/payments`, `GET /v1/billers` | List route absent in API; no status filter; no agent/customer distinction. |
| `/payments/:reference` | customer, agent | ⚠️ | `GET /v1/payments/{reference}` | Owner payload drift; no refund action; no notifications; service always null; no `failureCode`/`currency`/`initiatedBy`. |
| `/support` | support | ⚠️ | `GET /v1/support/payments/{reference}`, `POST /v1/support/users/{id}/block`, `POST .../unblock` | Block/unblock routes absent in API; no user search/list, payments list, refund queue or reconciliation queue; lookup requires an exact reference. |
| `/admin` | admin | ⚠️ | `GET /v1/billers` (wrong), `PATCH /v1/admin/billers/{id}`, `POST .../disable`, `GET/PUT /v1/admin/fee-rules`, `GET /v1/admin/reports/daily-totals` | No admin biller list/get/create/enable/services, users, verification, promotions, settings, reconciliation jobs, audit log; daily totals absent; fee-rule envelope/type mismatch. |
| `/design` | authenticated | ✅ | none | Internal kitchen sink; not a product surface. |
| `*` | any | ⚠️ | none | Redirects to `/`; no product 404 page. |

### Missing routes

| Required surface | Route to add | Spec operations |
| --- | --- | --- |
| Customer refunds | `/refunds`, action on payment detail | `POST /v1/payments/{reference}/refund-requests`, `GET /v1/refund-requests` |
| Notifications | `/notifications` + nav badge | `GET /v1/notifications` |
| Agent customer lookup | `/agent/lookup` or panel in `/pay` | `GET /v1/agent/customers/lookup` |
| Agent pay-on-behalf | `/agent/pay` or customer context in `/pay` | `POST /v1/agent/payments` |
| Support users | `/support/users` | `GET /v1/support/users` |
| Support payments | `/support/payments` | `GET /v1/support/payments` |
| Support refunds | `/support/refunds` | `GET /v1/support/refund-requests`, approve, reject |
| Support reconciliation | `/support/reconciliation` | `GET/PATCH /v1/support/reconciliation/items` |
| Admin billers | `/admin/billers`, `/admin/billers/:id` | list/get/create/update/enable/disable, service create/update |
| Admin users | `/admin/users` | `GET/POST /v1/admin/users`, verification |
| Admin promotions | `/admin/promotions` | `GET/POST/PATCH /v1/admin/promotions` |
| Admin settings | `/admin/settings` | `GET /v1/admin/settings`, `PUT /v1/admin/settings/{key}` |
| Admin reconciliation | `/admin/reconciliation` | run, list jobs, job detail |
| Admin audit | `/admin/audit` | `GET /v1/admin/audit-log` |

---

## 3. Endpoint integration matrix

The web makes **21 API call sites** across **20 unique operations**
(`GET /v1/billers` is used by both `/pay` and `/admin`). Of the 20 operations,
five match the 1.1.0 shape closely, nine drift, and six have no API route.

| # | Web caller | Endpoint | Spec op | API status | Web impact |
| --- | --- | --- | --- | --- | --- |
| 1 | `features/auth/api.ts` | `POST /v1/auth/register` | ✅ | ✅ | Works. |
| 2 | `features/auth/api.ts` | `POST /v1/auth/login` | ✅ | ✅ | Works. |
| 3 | `features/auth/api.ts` | `GET /v1/auth/me` | ✅ | ✅ | Works. |
| 4 | `features/wallet/api.ts` | `GET /v1/wallet` | ✅ | ✅ | Works. |
| 5 | `features/wallet/api.ts` | `GET /v1/wallet/transactions` | ⚠️ | ⚠️ | API emits `posted`/`reason`/extra `transactionId`/`type:"fee"`; 1.1 wants `pending\|completed\|failed`, `direction`, `currency`, `paymentReference`, `description`. UI derives direction from type and has no payment link. |
| 6 | `features/wallet/api.ts` | `POST /v1/wallet/top-ups` | ⚠️ | ⚠️ | Customer card top-up is not rendered; API rejects card. `agent_cash` is agent-only. Response omits `method`. No `Idempotency-Replayed` handling. |
| 7 | `features/pay/api.ts`, `features/admin/api.ts` | `GET /v1/billers` | ⚠️ | ⚠️ | Public item omits `description`; web tolerates it. Admin screen reuses this route and gets **403** on the real API. |
| 8 | `features/pay/api.ts` | `GET /v1/billers/{code}` | ⚠️ | ⚠️ | Services omit `code`/`amountMode`; input fields use internal shape. `BillerStep` cannot select a service (`service.code` undefined), so `/pay` stalls at step 1. |
| 9 | `features/pay/api.ts` | `POST /v1/payments/inquiries` | ❌ | ❌ | `/pay` fails on Continue. |
| 10 | `features/pay/api.ts` | `POST /v1/payments` | ❌ | ❌ | `/pay` fails on Pay now. |
| 11 | `features/payments/api.ts` | `GET /v1/payments` | ❌ | ❌ | `/payments` shows an error; no real list. |
| 12 | `features/payments/api.ts` | `GET /v1/payments/{reference}` | ⚠️ | ⚠️ | Owner payload leaks internals and `service` is always null; web only reads safe fields, but refund/notification data is absent. |
| 13 | `features/support/api.ts` | `GET /v1/support/payments/{reference}` | ✅ | ✅ | Shape is the support superset; only `notifications` stays empty until delivery is persisted (API Phase 3.2). |
| 14 | `features/support/api.ts` | `POST /v1/support/users/{id}/block` | ❌ | ❌ | Support block fails 404. |
| 15 | `features/support/api.ts` | `POST /v1/support/users/{id}/unblock` | ❌ | ❌ | Support unblock fails 404. |
| 16 | `features/admin/api.ts` | `GET /v1/billers` (admin list) | ⚠️ | ⚠️ | Wrong endpoint/role: public catalog is customer/agent only. |
| 17 | `features/admin/api.ts` | `PATCH /v1/admin/billers/{id}` | ⚠️ | ⚠️ | Works for `{isActive}` only; description edits not supported; response is internal snapshot. |
| 18 | `features/admin/api.ts` | `POST /v1/admin/billers/{id}/disable` | ⚠️ | ⚠️ | Works, but no `enable` route is called; web reuses PATCH for enable. Response drift. |
| 19 | `features/admin/api.ts` | `GET /v1/admin/fee-rules` | ⚠️ | ⚠️ | Web expects `{data: FeeRule[]}`; API returns a bare internal array, so the admin fee list renders empty against the real API. |
| 20 | `features/admin/api.ts` | `PUT /v1/admin/fee-rules/{id}` | ⚠️ | ⚠️ | Web sends `percentage` as a JSON number; 1.1 defines `Percentage` as a decimal string. Tiered rules are read-only. |
| 21 | `features/admin/api.ts` | `GET /v1/admin/reports/daily-totals` | ❌ | ❌ | Admin daily totals show an error. |

### Spec operations with no web surface

Grouped by role (callback and health are not web surfaces):

| Role | Missing client/UI |
| --- | --- |
| Customer | `POST /v1/payments/{reference}/refund-requests`, `GET /v1/refund-requests`, `GET /v1/notifications`; card top-up method; payment status filter. |
| Agent | `GET /v1/agent/customers/lookup`, `POST /v1/agent/payments`; agent-specific navigation and commission context. |
| Support | `GET /v1/support/users`, `GET /v1/support/payments`, `GET /v1/support/refund-requests`, approve, reject, `GET /v1/support/reconciliation/items`, `PATCH /v1/support/reconciliation/items/{id}`. |
| Admin | `GET /v1/admin/billers`, `POST /v1/admin/billers`, `GET/PATCH /v1/admin/billers/{id}`, `POST /v1/admin/billers/{id}/enable`, `POST /v1/admin/billers/{id}/services`, `PATCH /v1/admin/services/{id}`, `GET/POST /v1/admin/users`, `POST /v1/admin/users/{id}/verification`, `GET/POST /v1/admin/promotions`, `PATCH /v1/admin/promotions/{id}`, `GET /v1/admin/settings`, `PUT /v1/admin/settings/{key}`, `POST /v1/admin/reconciliation/run`, `GET /v1/admin/reconciliation/jobs`, `GET /v1/admin/reconciliation/jobs/{id}`, `GET /v1/admin/audit-log`. |

So: **20 of the 50 web-relevant spec operations (52 minus the callback and the
health probe) have a client call; 30 do not.** That number overstates
readiness, because six of the 20 have no API route at all and nine more drift
from the 1.1.0 shape.

---

## 4. Missing screens and flows by role

### 4.1 Customer

1. **Card top-up**
   - `WalletPage` opens `CustomerTopUpInfo` for customers, which only tells
     them to visit an agent. The spec's `TopUpRequest.method` includes `card`,
     and US-08 requires a card top-up.
   - Add a method selector (`card` / `agent_cash`), card token field or
     simulated provider, a success/failure result, and a wallet refresh.
   - Until the API provider exists, show an explicit unavailable state rather
     than a dead end; do not render a fake card form that always fails.
   - Agent cash stays agent-only; keep the customer ID / account ID handoff.

2. **Refund requests**
   - No way to request a refund or see refund status.
   - Add a refund action on `PaymentDetailPage` for the owner's `COMPLETED`
     payment only, with a reason of 3–500 characters and a two-step
     confirmation.
   - Add `/refunds` with `GET /v1/refund-requests`, status filter
     (`pending|approved|rejected`) and pagination.
   - Map `409` to "a refund request is already open" and `404`/`422` to
     actionable copy.

3. **Notifications**
   - No notification screen, nav item or badge.
   - Add `/notifications` with `GET /v1/notifications`, pagination, channel
     (`sms|email|push`), status (`pending|sent|failed|undelivered`) and
     timestamps.
   - Add a nav badge only if the contract exposes unread counts; 1.1.0 does
     not, so use a plain list link.

4. **Payment detail completeness**
   - Show `initiatedBy`, `currency`, `failureCode`, `biller`, `service`,
     `billerReference`, `notifications` and refund status.
   - Keep the owner projection free of ledger/outbox internals; those belong
     only to the support view.
   - Link a wallet transaction to its payment using `paymentReference`.

5. **Payment list**
   - Add a status filter (`PaymentStatus`), newest-first ordering and
     pagination metadata. The API route must land first.
   - Show a clear state for `UNKNOWN`, `FAILED` vs `REFUNDED` and a "check
     again" action.

6. **Inquiry behavior**
   - Replace the `TOPUPNET` hardcode with `BillerService.amountMode`
     (`fixed|open`), falling back to an explicit amount field only for `open`.
   - Treat `InquiryResponse.status = pending|unavailable` as first-class
     states with retry.
   - On `422 PaymentError`, show the returned `payment` and reference; today
     `callApi` throws away everything except `code`/`message`/`details`.

### 4.2 Agent

1. **Customer lookup**
   - Add exact identifier/phone lookup (`q` is `identifier`, min 3) returning
     `CustomerLookup` with **masked phone**, verification level and status.
   - Never render the full phone number; reuse `features/support/mask.ts`.

2. **Pay on behalf of a customer**
   - Add a customer context to `/pay` or a dedicated `/agent/pay`.
   - Call `POST /v1/agent/payments` with `customerId` + `inquiryId` and the
     same idempotency-key discipline; show customer debit and agent commission
     on the result/detail.
   - Handle `404` (unknown customer), `422` `PaymentError` and `409`
     idempotency conflicts.
   - The current agent nav is identical to the customer nav; split it.

3. **Agent cash top-up**
   - The form exists and sends `{amount, method:'agent_cash', customerId}`.
     Once a lookup exists, select the customer instead of pasting a raw UUID.
   - Show a receipt with reference and the customer's masked identity.

### 4.3 Support

1. **User search and account actions**
   - Replace the raw-UUID block/unblock form with `GET /v1/support/users?q=…`
     (min 3 chars, optional `status`), then block/unblock the selected row.
   - Keep the reason (3–500 chars), inline confirmation and masked-phone
     success message.
   - Add pagination and an empty/error state.

2. **Payment search**
   - Add `GET /v1/support/payments` filters: `customerId`, `status`, `from`,
     `to`, pagination, newest first.
   - Keep the existing reference lookup as a quick action.

3. **Refund queue**
   - Add `GET /v1/support/refund-requests` (default `status=pending`) with
     approve/reject actions.
   - Reject requires a reason (3–500); approve may accept review notes if the
     API supports them. Confirm both inline.
   - Show payment reference, amount, customer, reason and timestamps.

4. **Reconciliation queue**
   - Add `GET /v1/support/reconciliation/items` with difference type, both
     amounts, status and pagination.
   - Add `PATCH .../{id}` to mark `reviewed|resolved` with notes (max 1000).
   - Show `missing_in_biller`, `missing_in_paylink`, `amount_mismatch` and
     `status_mismatch` with distinct, non-colour-only labels.

### 4.4 Admin

1. **Biller and service management**
   - Replace the public-list hack with `GET /v1/admin/billers?status=all`
     (or `active|inactive`), paginated and searchable.
   - Add `GET /v1/admin/billers/{id}`, create, edit description/isActive,
     **enable**, disable, add service, edit/disable service.
   - Service form fields: `code`, `name`, `minAmount`, `maxAmount`,
     `amountMode`, `inputFields[]` (`name`, `label`, `type`, `required`,
     `validation`), `isActive`.
   - Keep `protocol` internal; never render it.

2. **Users**
   - Add `GET /v1/admin/users` with `q`, `role`, `status`, pagination.
   - Add `POST /v1/admin/users` for agent/support/admin creation; show
     `409` identifier/email/phone conflicts.
   - Add verification-level changes via
     `POST /v1/admin/users/{id}/verification` with the current level and
     reason.

3. **Promotions**
   - Add list/create/edit/deactivate with `billerCode`, `startsAt`, `endsAt`,
     `isActive`; use datetime inputs and validate start < end.

4. **Settings**
   - Add `GET /v1/admin/settings` and `PUT /v1/admin/settings/{key}`.
   - Render a typed editor per `Setting.type`
     (`string|number|integer|boolean`), show description and last
     update/author, and surface `404` for unknown keys / `422` for bad types.

5. **Reconciliation**
   - Add a business-date picker and `POST /v1/admin/reconciliation/run`
     (202), then poll/list `GET /v1/admin/reconciliation/jobs` and show job
     detail with counts, status and `errorMessage`.

6. **Audit log**
   - Add `GET /v1/admin/audit-log` with actor, action, date range and
     pagination; render resource type/id, reason, metadata and time.

7. **Daily totals**
   - The screen exists but the API route is missing. Fix the date handling:
     `today()` uses `toISOString()` (UTC), so a local date near midnight can
     be off by one. Use a local-date helper.

8. **Fee rules**
   - Fix the response envelope (`{data}` vs bare array), map internal
     `billerId/category/type/config` to `billerCode/serviceCode/type/
     fixedAmount/percentage/minimumFee/tiers`, and change `percentage` to a
     decimal string.
   - Add create/tiered editing only after the API contract stabilizes.

---

## 5. Page-by-page gap detail

### 5.1 Landing (`/`)

Works. Public copy, pricing preview, FAQ, responsive nav and dark mode are
covered by tests. The "Register as an agent" CTA opens customer registration;
the spec does not define public agent self-registration, so keep the CTA only
if it states "ask an admin" or remove it.

### 5.2 Auth (`/login`, `/register`)

Works against the real API. Gaps:

- `AuthProvider` treats a failed `/auth/me` as a lost session; a blocked
  account will be logged out, which is acceptable but should show a specific
  blocked message.
- `canAccessPath` only allows the role's home subtree. A customer who follows
  a deep link to `/pay` or `/payments/…` while anonymous is sent to `/wallet`
  after login because `/payments` does not start with `/wallet/`. Fix the
  allow-list to include the role's nav routes.
- No admin/staff creation; that belongs in `/admin/users`.
- No verification upgrade for customers; the spec exposes it through the
  admin route only.

### 5.3 Wallet (`/wallet`)

Works against the real API for balance and history, with drift:

- `TransactionList` derives direction from `type` (only `payment` is debit)
  and has no `paymentReference`, `currency` or spec `status` vocabulary.
  Adopt `direction` from 1.1.0 and drop the type heuristic.
- The top-up button opens an information card for customers and an agent-cash
  form for agents. There is no card flow (see §4.1).
- No filter or date range; the spec has none, so pagination is enough.
- No link from a payment transaction to its payment detail.
- The top-up response `method` is not rendered; add it to the receipt.

### 5.4 Pay a bill (`/pay`)

The strongest flow in the app, but it currently proves only the mock:

- `BillerStep` filters services by `isActive` and keys by `code`. The real API
  omits `code` and `amountMode`; service selection cannot proceed.
- `DetailsStep` expects `inputFields[].type`, `.required` and
  `.validation`; the real API returns `validationRegex`, `isRequired` and no
  type, so required/format checks silently disappear.
- `validation.ts` hardcodes `TOPUPNET` as the only top-up biller. Replace it
  with `amountMode === 'open'`.
- `PayPage` handles `success`, `pending` and `unavailable` inquiry statuses,
  expiry, price refresh and double-click protection well. Keep that logic.
- `createPayment` sends `Idempotency-Key`; good. No `Idempotency-Replayed`
  handling; on replay the UI should show the original payment, not a new
  outcome.
- `outcomeForError` loses the `PaymentError.payment` payload and the
  field-level `ValidationError.errors`. Extend the error model to keep
  `payment`, `errors` and `requestId` from the body.
- The review shows bill/fee/total but not `amountMode`, currency or the
  customer's remaining balance; add balance context if the API provides it.
- No agent customer context; `/pay` always pays from the signed-in wallet.

### 5.5 Payments (`/payments`)

- Calls the missing `GET /v1/payments`; the screen is empty/error against the
  real API.
- No status filter, date filter or search. 1.1.0 supports `status`.
- Uses infinite "Load more" with page/limit; good for the contract.
- No agent/customer scope indicator. The API scopes by caller; the UI should
  say "My payments" or "Payments I processed".
- The list renders biller name from a separate public billers query; if that
  query fails, it falls back to the biller code. Acceptable.

### 5.6 Payment detail (`/payments/:reference`)

- Renders status, amounts, biller/service, reference, failure reason, history
  and polling. Good foundation.
- Missing `initiatedBy`, `currency`, `failureCode` and notifications.
- `service` is always null until the API stores `service_id`.
- No refund action or refund-status panel.
- No "contact support" / reference copy for unresolved `UNKNOWN` payments
  beyond the banner; add a support reference and last-checked time (already
  present).
- Polling stops at `COMPLETED`, `REJECTED`, `REFUNDED`; `FAILED` keeps
  polling by design. Confirm the API's finality rules before launch.

### 5.7 Support (`/support`)

- Payment lookup by reference works and renders history, ledger and
  notifications. Notifications are always empty until the API persists them.
- Block/unblock is a raw UUID form. The spec requires a searchable user list;
  replace the input with `GET /v1/support/users`.
- No payments list/search, refund queue or reconciliation queue.
- No reason/notes display for past account actions; the audit log is the
  source for that, and there is no support-facing audit view in 1.1.0.
- The support page is a single column; use tabs/sections for lookup, users,
  payments, refunds and reconciliation.

### 5.8 Admin (`/admin`)

- Daily totals, billers and fee rules are stacked in one page. It needs tabs
  or separate routes as the surface grows.
- Billers come from the public endpoint; enable/disable uses PATCH + disable.
  There is no create, get, enable, service create or service edit.
- Fee rules are read-only for tiered rules; fixed/percentage edits exist but
  the response envelope and percentage type do not match 1.1.0.
- No users, promotions, settings, reconciliation, audit log or verification.
- No pagination on billers or fee rules.

### 5.9 Missing role surfaces

- **Agent**: no lookup/pay-on-behalf. The agent sees customer pages and can
  only pay from its own wallet.
- **Notifications**: no page, nav or badge.
- **Refunds**: no customer request/list or support review.
- **Support**: no users/payments/refunds/reconciliation lists.
- **Admin**: no users/promotions/settings/reconciliation/audit/verification.

---

## 6. Cross-cutting frontend gaps

### 6.1 Contract and codegen

- `apps/web/openapi/openapi.json` is 1.0.0 and is the input to `codegen`.
  It is missing the 12 paths/16 operations/16 schemas listed in §0.
- `predev`, `pretest` and `prebuild` all run `codegen`; a stale file silently
  rewrites `src/api/schema.d.ts` and hides drift.
- There is no contract snapshot test and no CI diff between the API's exported
  spec and the web's generated types.
- `src/api/types.ts` aliases old schema names (`PaymentDetail` used for both
  owner and support payloads). 1.1.0 splits `PaymentDetail` and
  `SupportPaymentDetail`.

**Fix:** replace the file with the API's 1.1.0 export, regenerate, add a
contract test that compares operation/path/schema coverage, and stop treating
codegen as a build step that can mutate an outdated source.

### 6.2 Errors and request IDs

- `apiClient` sends `X-Request-Id` on every request. Good.
- `AppError.requestId` reads **only** the `x-request-id` response header.
  The 1.1.0 error body carries `requestId`; the API currently does not echo the
  header. Read the body first, then the header, then `''`.
- `appErrorFromResponse` ignores `ValidationError.errors`, so server-side
  field errors are shown as a generic "check the fields" message.
- It also loses `PaymentError.payment` and `PaymentFailureCode`; the payment
  outcome cannot show the reference of a rejected payment.
- `messagesByCode` is a hand-maintained map of internal codes. Replace it with
  the spec's `ErrorCode`, `PaymentRejectionCode` and `PaymentFailureCode`
  enums and copy for each.
- `fallbackCode` invents `BAD_REQUEST`/`SERVER_ERROR` strings that are not in
  the contract. Use the spec vocabulary.
- No global error surface; each screen renders its own `ErrorState`. Fine for
  now, but add a shared request-ID line to support/admin error states.

### 6.3 Idempotency

- `useIdempotencyKey` and `useIntentKey` are well designed: one key per form
  or review fingerprint; retries reuse it; success regenerates.
- The UI does not read `Idempotency-Replayed: true`. A replay should render the
  original result with a subtle "already submitted" note, not a fresh
  animation or duplicate toast.
- `409 IDEMPOTENCY_KEY_REUSED` and `409 REQUEST_IN_PROGRESS` are not mapped
  to specific copy. Add both to the error map and to the payment/top-up
  outcome states.
- Agent payment and refund/approval mutations need their own keys; do not
  reuse the payment key.

### 6.4 Pagination and filtering

- `Pagination` is a "load more" control. Fine for wallet/payments infinite
  lists; admin/support tables need page numbers or a shared page/limit hook.
- `pageOf` in MSW already implements page/limit/totalItems/totalPages; mirror
  it in a shared `usePaginatedQuery` and a `Table` footer.
- Add filter state to the URL query string for support/admin screens so links
  and back/forward work.
- The API plan standardizes `page` (1+) and `limit` (1..100, default 20); the
  web must validate/clamp before sending.

### 6.5 Roles, navigation and deep links

- `roles.ts` maps only three customer routes, one support route and one admin
  route. New surfaces need nav entries and role arrays.
- `canAccessPath` allows only the role's home subtree. Customer deep links to
  `/pay` and `/payments/...` are dropped after login. Change it to an explicit
  allow-list per role (`/wallet`, `/pay`, `/payments`, `/refunds`,
  `/notifications`).
- `RequireRole` renders a denial page inside the shell, not a redirect. That
  is acceptable, but ensure `homeForRole` is never undefined.
- `AppShell` marks only `/admin` and `/support` as wide. New table-heavy
  support/admin routes will inherit the wide layout; customer refunds and
  notifications should stay narrow.
- No product 404 page; `*` redirects to `/`, which hides broken links.

### 6.6 Types and money

- `WalletTransaction` in the generated schema lacks `direction`, `currency`
  and `paymentReference`; the UI compensates with a type heuristic.
- `BillerService` lacks `amountMode`; the UI hardcodes the top-up biller.
- `InputField` in the web schema matches 1.1.0, but the API does not; the UI
  silently treats every field as optional string.
- `FeeRule.percentage` is `number`; 1.1.0 defines `Percentage` as a decimal
  string. `rateFromInput`/`bodyForRule` must change together with the API.
- `Payment` lacks `failureCode`; `PaymentDetail` lacks the split between owner
  and support payloads.
- `money.ts` is correct: no floats, BigInt minor units, two-decimal validation.
  Keep all new screens on it; do not parse API money with `Number`.

### 6.7 Mocks

- `src/mocks` implements 20 operations: auth, wallet, billers, payments
  (inquiry/create/list/detail/support detail), support block/unblock, admin
  fee rules/billers/daily totals.
- Missing handlers for every new surface: refunds, notifications, agent
  lookup/payments, support users/payments/refunds/reconciliation, admin
  users/promotions/settings/reconciliation jobs/audit, biller create/enable/
  services, verification.
- Mocks are more permissive than the API:
  - admin may read `GET /v1/billers`;
  - card top-ups always succeed;
  - fee rules use `{data}`;
  - payments complete via timers.
  These differences hide exactly the integration bugs this report lists.
- Mocks reset on reload and keep no persisted notifications; fine for demos.
- `VITE_USE_MOCKS=true` is the default in `.env.example`; the release build
  and README real-API path must be exercised in CI.

### 6.8 Testing and accessibility

- 30 test files / 137 tests; strong component and page coverage for the
  current screens.
- The suite has shown intermittent cross-file failures in
  `PayPage`, `PaymentDetailPage`, `SupportPage` and `RegisterPage` under
  parallel runs (different tests fail per run; a clean rerun passes). Treat
  this as flakiness to fix before the parity gate: isolate MSW state, avoid
  shared timers, and avoid `act()` warnings.
- No Playwright/browser E2E, no axe/accessibility automation, no visual
  regression. The demo script is manual.
- New tables need responsive behavior: the shared `Table` should scroll or
  collapse columns at 360px; do not copy the desktop-only admin layout.
- New dialogs (refund confirmation, reject reason) must reuse `Dialog` focus
  trapping and Escape handling.
- Keep the existing `aria-live` status announcements for polling and
  mutations.

### 6.9 Environment and CORS

- `VITE_API_URL` defaults to `http://localhost:3000`; Vite injects it at build
  time.
- The API hardcodes CORS to `http://localhost:5173`. The Docker web image is
  served from `http://localhost:8080`, so real-API mode fails there until the
  API reads allowed origins from config.
- `X-Request-Id`, `Idempotency-Key` and `Authorization` must be allowed and
  exposed headers; the web sends all three.
- No runtime configuration: the same bundle cannot point at a different API
  without a rebuild. Acceptable for the course project; document it.

### 6.10 State and performance

- Query keys are organized per feature; wallet invalidation after payment is
  correct.
- New list screens should share a `listKeys` factory and avoid ad-hoc keys.
- `PayPage`, `PaymentsPage` and `WalletPage` are eagerly imported; the app
  bundle is ~447 kB raw / 139 kB gzip. Fine now, but add lazy routes for the
  growing admin/support surfaces.
- No optimistic updates needed; keep server-confirmed mutations and toasts.

---

## 7. Data and type changes required

| Area | Web change | Needed by |
| --- | --- | --- |
| Contract | Replace `openapi/openapi.json` with 1.1.0; regenerate `schema.d.ts`; add a coverage test. | all |
| Errors | `AppError` keeps `details`, `errors`, `payment`, `requestId`; spec code enums. | all |
| Wallet tx | Adopt `direction`, `currency`, `paymentReference`, spec `status`; drop type heuristic. | wallet |
| Biller/service | Add `amountMode`; use `service.code`; map input fields from `validation`/`required`/`type`. | pay/admin |
| Payment | Add `failureCode`; split `PaymentDetail` vs `SupportPaymentDetail`; add refund link/status. | payments |
| Fees | `percentage` as decimal string; map `billerCode`/`serviceCode` and flat fields. | admin |
| New types | `Notification`, `RefundRequest`, `RefundRequestPage`, `CustomerLookup`, `UserPage`, `Setting`, `SettingList`, `Promotion`, `PromotionPage`, `PromotionUpdateRequest`, `ReconciliationItem`, `ReconciliationJob`, `ReconciliationJobPage`, `AuditLog`, `AuditLogPage`, `AdminUserCreateRequest`, `AmountMode`, `Percentage`. | new screens |
| Query | Shared page/limit hook and filter state. | lists |
| Routing | Role allow-lists and nav entries for every new route. | all |

---

## 8. Phased completion plan (speed-optimized)

Effort: **S** ≈ 0.5–1 day, **M** ≈ 2–3 days, **L** ≈ 4–5 days for one
engineer familiar with this repo. **W0 is a hard gate.** After W0, W1 and W2
are serial on the API; W3–W6 can run in parallel where dependencies allow.

### Phase W0 — Contract lock and frontend foundations (critical path)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W0.1 Contract source** | Replace `apps/web/openapi/openapi.json` with the supplied 1.1.0 export; regenerate; remove any stale hand edits; add a coverage test comparing paths/operations/schemas. | S | `codegen` is deterministic; all 52 operations and 65 schemas are present; CI fails on drift. |
| **W0.2 Error + request ID** | Extend `AppError` with `errors`, `payment`, body `requestId`; read body/header/fallback; map spec error codes; show field errors. | M | Error fixture tests for 400/401/403/404/409/422/500; rejected payment keeps its reference; every error can show a request ID. |
| **W0.3 Idempotency UX** | Handle `Idempotency-Replayed`, `409 IDEMPOTENCY_KEY_REUSED`, `409 REQUEST_IN_PROGRESS`; keep one key per intent across retries. | S | Replay shows the original result; duplicate/in-progress copy tested for top-up and payment. |
| **W0.4 Routing + roles** | Explicit role allow-lists, new nav entries, product 404, deep-link restore fix, wide/narrow layout rules. | S | Deep link to `/payments/…` survives login; each role sees only its routes; unknown path shows 404. |
| **W0.5 Shared list/table primitives** | Page/limit hook, filter state in URL, table footer, responsive table, reuse `Pagination`/`Table`/`Dialog`/`Toast`. | M | Wallet/payments migrate to the shared hook; support/admin tables use it; 360px check passes. |
| **W0.6 MSW parity harness** | Handlers and fixtures for all 1.1.0 web-facing operations; make mocks as strict as the API (no admin public list, no card success, `{data}` envelopes only where specified). | M | Mock contract tests cover every screen; MSW responses validate against the spec shapes. |

### Phase W1 — Current-surface parity (after API 0/1)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W1.1 Wallet parity** | Map spec transaction fields; link `paymentReference`; render top-up `method`; keep money helpers. | S | Wallet works against the real API; no `posted`/`reason` assumptions; tests updated. |
| **W1.2 Catalog + pay parity** | `service.code`, `amountMode`, input-field model; remove `TOPUPNET` hardcode; preserve inquiry/expiry/double-click logic. | M | Fixed and open services render correctly; service selection works against the real catalog. |
| **W1.3 Payment list/detail parity** | Real `GET /v1/payments`, status filter, owner projection, `failureCode`/`currency`/`initiatedBy`, no internal fields. | M | List/detail pass against the API; owner/support payloads are separate types. |
| **W1.4 Support/admin current screens** | Support lookup; block/unblock via real routes (once present); admin biller list via admin route; fee-rule envelope/percentage; daily totals. | M | `/support` and `/admin` render real data; no 403/404/empty-list surprises. |

**Gate:** the existing screens must work against the real API before adding
new product surfaces. Mocks alone do not satisfy this gate.

### Phase W2 — Customer money path (after API 2.x)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W2.1 Inquiry + payment UI** | Real inquiry and payment calls, `PaymentError` payment/reference, 200 vs 202 outcomes, balance context. | M | Success/refusal/timeout/rejection/replay scenarios pass against the API. |
| **W2.2 Payments list + filters** | Status filter, pagination, empty/error, agent scope copy. | S | Filter/page metadata tests; list matches API ordering. |
| **W2.3 Payment detail + polling** | Refund entry point placeholder, notifications section, `UNKNOWN` guidance, request ID. | S | Detail shows all owner fields; polling converges and announces; no internals. |

### Phase W3 — Customer self-service (after API 3.x)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W3.1 Refunds** | Create request on eligible payment; `/refunds` list; status chips; 409/404/422 copy. | M | Own-COMPLETED rule; duplicate-open 409; list pagination; tests. |
| **W3.2 Notifications** | `/notifications` list with channel/status/time; nav entry; empty/error. | S | Pagination and scoping tests; no unread assumptions. |
| **W3.3 Card top-up** | Method selector, card token/simulated provider, success/failure refresh; explicit unavailable state if the API provider is absent. | M | Customer can complete a card top-up or sees a truthful unavailable state; agent cash unchanged. |

### Phase W4 — Agent (after API 2.6)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W4.1 Customer lookup** | Exact identifier/phone search; masked phone; verification/status; select customer. | S | No full phone in DOM; 404/empty/error states. |
| **W4.2 Agent payment** | Customer context + inquiry + `POST /v1/agent/payments`; commission display; idempotency. | M | Agent e2e: customer debited, commission shown, duplicate click one payment. |
| **W4.3 Agent navigation** | Separate agent nav/home; cash top-up uses selected customer. | S | Role navigation tests; agent never sees customer-only actions it cannot use. |

### Phase W5 — Support console (after API 3.1/4.3/4.4/5.1)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W5.1 Users** | Search/list `q`/status, pagination, block/unblock with reason and masked result. | M | Search min-length, empty, 404, block/unblock tests. |
| **W5.2 Payments** | List with customer/status/date filters; open detail. | S | Filter and pagination tests; reference lookup retained. |
| **W5.3 Refund queue** | Pending list, approve, reject with reason, review notes. | M | Approve/reject state changes; 409/404/422 copy; audit-visible. |
| **W5.4 Reconciliation queue** | Difference list, filters, review/resolve with notes. | M | Four difference types; status transitions; pagination. |

### Phase W6 — Admin console (after API 4.x/5.x)

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W6.1 Billers + services** | Admin list/get/create/edit/enable/disable; service create/edit/disable; input-field editor; status filter. | L | Full CRUD against the API; disabled items visible; pay flow sees the new catalog. |
| **W6.2 Users + verification** | List/search/create staff; verification change with reason. | M | Role/status filters; 409 conflicts; audit-visible. |
| **W6.3 Promotions** | List/create/update/deactivate; date validation. | S | Date/active tests; pagination. |
| **W6.4 Settings** | Typed list/edit; audit/last-updated; 404/422. | M | Each value type round-trips; invalid type rejected. |
| **W6.5 Reconciliation + audit** | Run job, jobs list/detail with polling; audit filters/pagination. | M | Job status/counters; audit filters; no duplicate runs. |
| **W6.6 Daily totals + fee rules** | Local date handling; envelope/type fixes; tiered read-only until API supports editing. | S | Totals match seeded data; fee list/edit contract fixtures. |

### Phase W7 — Parity gate and release

| Task | Scope | Effort | Exit criteria |
| --- | --- | --- | --- |
| **W7.1 Browser E2E** | Playwright flows for customer pay (sync/202/timeout/reject), agent pay, refunds, notifications, support, admin. | M | Green in CI against real API + mock billers. |
| **W7.2 Accessibility + responsive** | axe smoke, keyboard paths, 360px/1280px checks for every route. | S | No serious axe violations; no horizontal overflow; focus/dialog tests. |
| **W7.3 Contract + mock parity** | Spec fixtures, MSW strictness, codegen diff, error/request-ID/idempotency tests. | M | All 1.1.0 web operations covered; mocks cannot accept API-invalid shapes. |
| **W7.4 Release** | Real-API smoke, Docker origin CORS, remove mock default from release docs/image, update README. | S | Documented real-API path works from a clean checkout. |

---

## 9. Critical path, dependencies and parallelization

```text
Week 1  W0 (contract, errors, routing, list primitives, MSW parity)
Week 2  W1 (current screens against real API)  ||  W4.1 customer lookup
Week 3  W2 (inquiry/pay/list/detail)           ||  W5.1–W5.2 (support users/payments)
Week 4  W3 (refunds/notifications/card)        ||  W5.3–W5.4 (refund/recon queues)
Week 5  W6 (admin console)                     ||  W7.1–W7.2 (E2E/a11y)
Week 6  W7.3–W7.4 (contract parity/release)
```

Dependencies:

- **W0.1** needs API 0.1: the API publishes the single committed 1.1.0
  export (one path, version `1.1.0`). The web copies that artifact and never
  hand-edits it; a contract test compares the two.
- **W1.2** needs API 4.1 (catalog `description`, `code`, `amountMode`, input
  fields).
- **W1.3** needs API 2.2 + 2.5 (payment columns, list, owner projection).
- **W1.4** needs API 4.2 + 4.3 + 4.6 + 5.3 (admin billers, users, fees,
  daily totals).
- **W2.1** needs API 2.1 + 2.3 (inquiry, creation, `PaymentError`).
- **W2.3** needs API 2.4 (timeout/re-query) and 3.2 (notifications for the
  detail panel).
- **W3.1** needs API 3.1; **W3.2** needs 3.2; **W3.3** needs a card provider
  or an explicit unavailable contract.
- **W4.2** needs API 2.6.
- **W5.1–W5.2** need API 4.3 + 4.4; **W5.3** needs 3.1; **W5.4** needs 5.1.
- **W6.1** needs API 4.1 + 4.2; **W6.2** needs 4.3; **W6.3** needs 4.6;
  **W6.4** needs 4.5; **W6.5** needs 5.1 + 5.2; **W6.6** needs 4.6 + 5.3.
- **W7** needs every track.

Fast split with two engineers after W0:

- **Engineer A (customer money):** W1.1–W1.3 → W2 → W3 → W4.
- **Engineer B (back office):** W1.4 → W5 → W6, with W0.5/W0.6 shared.
- One owner for W7 and the contract suite; do not let feature PRs change the
  contract.

If only one engineer: W0 → W1 → W2 → W3 → W5.1–W5.3 → W6.1/W6.6 → W4 →
W6.2–W6.5 → W7. This protects the customer path and the admin catalog first.

---

## 10. Test gates per phase

- **W0:** contract coverage test; error/request-ID fixtures; idempotency
  replay/conflict tests; role/deep-link tests; list hook tests; MSW strictness
  tests.
- **W1:** each existing screen against the real API (or a recorded contract
  fixture): wallet, catalog, inquiry form, payments list/detail, support
  lookup, admin billers/fees/totals.
- **W2:** pay success, 202, timeout, rejection, duplicate click, replay,
  refreshed inquiry, insufficient funds/day limit.
- **W3:** refund eligibility, duplicate open request, approve/reject,
  notification list/pagination, card success/failure/unavailable.
- **W4:** agent lookup, masked phone, pay-on-behalf, commission, 404/422/409.
- **W5:** user search, block/unblock, payments filters, refund queue,
  reconciliation transitions.
- **W6:** biller/service CRUD, users/verification, promotions dates, settings
  types, reconciliation jobs, audit filters, totals.
- **W7:** Playwright + axe + responsive + real-API smoke in CI.

Every phase keeps the current suite green (30 files / 137 tests) and adds
tests for the new surface. New screens must include loading, empty, error,
permission-denied and mobile states.

---

## 11. Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Building new screens against permissive mocks hides API gaps | Make MSW match 1.1.0 exactly; require a real-API acceptance run for every screen. |
| Stale codegen silently rewrites types | Commit the 1.1.0 spec, run codegen in CI, diff the output, and fail on drift. |
| Admin biller list keeps using the public endpoint | Switch to `/v1/admin/billers` in W1.4; add a role test that an admin gets 200. |
| Fee-rule envelope/percentage change breaks the form | Fix `getFeeRules` and `rateFromInput` together with API 4.6; fixture tests for fixed/percentage/tiered. |
| Service selection stays broken because `code` is missing | Ship API 4.1 before/with W1.2; contract test on `/v1/billers/{code}`. |
| Refund approval double-spends or duplicate requests | Server owns the rule; web disables the action while pending and maps 409; E2E covers duplicate submit. |
| Deep-link/role regression | Replace `canAccessPath` with explicit allow-lists and test each role's routes. |
| Test flakiness under parallel runs | Isolate MSW state, reset DB per test, fake timers, remove shared singletons; run the suite twice in CI. |
| Large admin/support forms become slow to build | Reuse `Table`, `Dialog`, `Field`, `Toast`, `Tag`, `Pagination`; one route per resource; no new UI library. |
| Docker/CORS breaks real-API mode | API reads allowed origins from config; web README documents 5173/8080; smoke test in W7. |
| Accessibility regressions on tables/dialogs | axe smoke + keyboard tests; reuse existing focus/aria patterns; no colour-only meaning. |

---

## 12. Definition of done

1. The web consumes the 1.1.0 type surface: 52 operations, 65 schemas, no
   stale local spec.
2. Every route works against the real API, not only MSW: auth, wallet, pay,
   payments, refunds, notifications, agent, support and admin.
3. All customer, agent, support and admin screens from §4 exist with the
   correct role guard and nav entry.
4. Errors match the spec envelope: `code`, `message`, `details`, `timestamp`,
   `requestId`; field errors and `PaymentError.payment` are rendered.
5. Every response/request can be correlated by request ID; every idempotent
   write handles replay, key reuse and in-progress.
6. Every list uses shared page/limit/filter behavior and URL state.
7. The pay flow works end-to-end with real inquiry/payment, 200/202/timeout/
   rejection and no double charge.
8. Refunds, notifications and reconciliation are usable by the roles that own
   them.
9. Browser E2E, axe and responsive checks pass in CI; the suite is
   deterministic under parallel runs.
10. The documented real-API path works from a clean checkout and from the
    Docker image, including CORS and build-time `VITE_API_URL`.
