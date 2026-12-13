# Web progress

## Task 1 — Scaffold and design system (done)

### Done

- Vite + React 19 + TypeScript strict, ESLint flat config, Vitest + React
  Testing Library on jsdom.
- `src/styles/tokens.css` (light/dark tokens, exact palette) and `base.css`
  (reset, typography, focus ring, `.money` tabular numbers, logical properties).
- Components, each with a test: Layout, Sidebar, PageTitle, Button, Field, Tag,
  EmptyState, ErrorState, Spinner, Toast.
- Router skeleton: `/login`, `/register`, `/wallet`, `/pay`, `/payments`,
  `/payments/:reference`, `/support`, `/admin`, `/design`; `/` redirects to
  `/wallet`.
- `/design` kitchen sink: every component and variant, typography, money row,
  light + dark, content column 760px, usable at 360px.
- `src/i18n/en.ts` holds every UI string.
- Adopted the supplied “PayLink Minimalist Document” theme: exact light/dark
  palette plus `on-accent`, `on-danger`, `on-success`, `on-warning` and
  `on-tag-*` tokens, 220px sidebar, 760px column, 36px vertical page padding,
  32/40 page titles, 15/22.5 body text and 100ms state transitions.
- README, `.env.example`, local `.gitignore`, codegen placeholder.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — 11 files, 25 tests, pass.
- `pnpm --filter @paylink/web build` — pass (`tsc --noEmit` + Vite).
- No hex colours outside `src/styles/tokens.css` (grep over CSS).
- Contrast audit of the supplied palette: all `on-*` pairs pass AA (4.52:1 or
  better). Accent text on white (3.88:1), danger text on dark (3.85:1) and
  muted text on the light subtle panel (4.22:1) are below AA for normal text;
  they are kept exactly as specified.
- Manual Playwright checks at 1280×900 and 360×800, light and dark: no console
  errors on any route; mobile drawer opens, closes from its ×, closes on Escape
  and returns focus to the Menu button; desktop shows the fixed sidebar and
  hides the menu button. Screenshots live in `/tmp/opencode/paylink-shots`
  (not committed).

### Assumptions

- React 19 is used, per the user's direction after the initial React 18 brief.
- `apps/web` pins TypeScript 5.9 because `typescript-eslint` 8.75 does not
  support the repository's TypeScript 7 native compiler API. Other packages
  keep TypeScript 7.
- jsdom is pinned to `~31.0.0`: 31.2.0 was published the same day and would
  require a `minimumReleaseAgeExclude` change in `pnpm-workspace.yaml`. The root
  workspace config is untouched.
- `openapi.json` is not in the repository (only `docs/openapi.yaml`), so
  `codegen` prints a placeholder. No API code, TanStack Query or MSW yet.
- Login and register render outside the app shell; all other routes share the
  Layout/Sidebar. A bare auth layout is deliberate for now.
- The wallet balance and design-page money value are static decimal strings
  (`"350.00"`); no money helpers or arithmetic exist in this stage.
- Status tags use the shared pastel `tag-*` tokens in both schemes: the
  supplied dark block only overrides surfaces, text and border.
- Production typography uses the system stack. Atkinson Hyperlegible,
  Commissioner and Source Code Pro are noted as Stitch-preview fonts only and
  are not loaded by the React app.
- There is no manual theme switch; light/dark follows the OS preference.
- Toast is a presentational live region; there is no global toast queue yet.
- Sidebar shows Admin and Design system to every role until auth/role gating
  arrives.

### Known gaps

- No `money.ts`, OpenAPI types/client, TanStack Query, MSW, auth or session.
- Forms do not submit (submit is prevented); wallet/payments data is static.
- No role-based navigation, route guards or 404 page (unknown paths redirect to
  the wallet).
- Three text pairings in the supplied palette are below WCAG AA for normal
  text: accent on white (3.88:1), danger on dark surfaces (3.85:1) and muted on
  the light subtle panel (4.22:1). They were not altered.
- Codegen is a placeholder.
- No committed browser/e2e tests; the Playwright checks above were run against
  the dev server manually.
- Theme follows `prefers-color-scheme` only; there is no manual toggle (as
  specified).

### Next step

Task 2: establish the API layer — resolve the OpenAPI source (convert
`docs/openapi.yaml` to `openapi.json` or codegen from YAML), add
`openapi-typescript` + `openapi-fetch`, a TanStack Query provider, MSW handlers
behind `VITE_USE_MOCKS`, `src/lib/money.ts` with validation/formatting tests, and
wire the first read paths (wallet and login) with loading, empty and error
states.

## Task 2 — API client, mocks and authentication (done)

### Done

- `openapi/openapi.json` is a mechanical JSON conversion of the repository's
  real `docs/openapi.yaml` (35 paths, 49 schemas). It is **not** an invented
  stand-in. `pnpm codegen` writes `src/api/schema.d.ts` with
  `openapi-typescript`; the generated file is git-ignored, and `dev`, `build`
  and `test` run codegen first.
- `src/api/client.ts`: `openapi-fetch` with `VITE_API_URL`, a 15s timeout,
  UUID `X-Request-Id`, and `Authorization: Bearer <token>` when a token exists.
- `src/api/errors.ts`: `AppError {status, code, message, requestId, details}`,
  `NetworkError` with `NETWORK_ERROR` / `NETWORK_TIMEOUT`, `normalizeError`,
  `appErrorFromResponse`, `callApi`, and `userMessage` with i18n copy.
- A 401 on a request that carried a token clears the session immediately and
  the provider redirects to `/login`.
- `src/mocks`: in-memory users, wallets, transactions, billers with input
  fields, and payments; MSW browser worker behind `VITE_USE_MOCKS=true` and a
  Node server in every test. Seed users are customer/agent/support/admin
  `@example.com`, password `password123` (mocks only).
- Auth: `AuthProvider` (token in memory + `sessionStorage`, session restored
  with `GET /v1/auth/me`), `useAuth`, `RequireAuth`, `RequireRole`,
  `AnonymousOnly`, role-aware redirects, login/register forms with validation,
  and logout in the sidebar account menu.
- Role navigation: customer/agent see Wallet, Pay a bill, Payments; support
  sees Support; admin sees Admin. `/design` stays available to signed-in users
  but is not in the sidebar.
- TanStack Query provider: no retry on 4xx, one retry otherwise, no
  refetch-on-focus.
- `src/test/render.tsx` renders the real route tree in a `MemoryRouter`; tests
  cover login success/failure, register validation and success, anonymous
  redirects, cross-role denial, 401 session clearing, logout, role sidebars,
  API error mapping and network/timeout mapping.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass (17 files, 42 tests).
- `pnpm --filter @paylink/web build` — pass (codegen + `tsc --noEmit` + Vite).
- Manual browser run with `VITE_USE_MOCKS=true` at 1280×900 and 360×800:
  customer/agent/support/admin login, role sidebars, logout, registration and
  the mobile drawer work. No application console errors; the only console line
  is the browser's expected `401 (Unauthorized)` resource entry after an
  intentional wrong-password attempt.
- No `parseFloat`, `Number()` or `toFixed` on amounts; no `any`; tokens are
  never logged.

### Assumptions

- `openapi.json` is generated from the real `docs/openapi.yaml`; there was no
  separate `openapi.json` supplied. Re-convert it if the YAML changes.
- MSW 3 renamed the unhandled-request option to `onUnhandledFrame`; the code
  uses the installed v3 API.
- `VITE_API_URL` defaults to `http://localhost:3000` when unset, matching the
  spec's local server block.
- Generated types are intentionally not committed. A fresh checkout should run
  `pnpm codegen` (the npm pre-scripts already do this for dev/build/test).
- The mocks cover auth, wallet reads, biller catalog reads and payment reads.
  Inquiry, payment creation, top-ups, admin mutations and notifications are not
  mocked yet.
- `/wallet`, `/pay`, `/payments` and their detail/support/admin pages are still
  placeholders; the client, mocks and guards around them are real.
- Role changes are not live: an already-issued token keeps its role until the
  next login or `/auth/me` refresh, matching the backend ADR.

### Known gaps

- The wallet, payments and biller pages do not consume the API yet, and
  `src/lib/money.ts` is still absent.
- No refresh token, revocation or server-side logout; logout is client-side
  disposal, as in the backend ADR.
- The 15s timeout path is implemented but only unit-tested through
  `normalizeError`; no fake-timer integration test.
- `X-Request-Id` is sent and echoed by mocks but not shown in the UI.
- Mock passwords are plaintext by design and must never be copied into a real
  backend.
- Error `details` are kept on `AppError` but no form maps server field errors
  back onto fields yet.
- `/design` has no sidebar entry, so it is only reachable by typing the URL.

### Next step

Task 3: add `src/lib/money.ts` with validation/formatting tests, then wire the
wallet page (balance, transactions, loading/empty/error) and the payment
history page to TanStack Query hooks over the generated client. After that,
connect the biller catalog and inquiry/payment flow and add the missing mocks.

## Task 3 — Money, idempotency, polling and the wallet (done)

### Done

- `src/lib/money.ts`: `isValidAmount`, `normalize`, `formatMoney`, `formatEgp`,
  `compareMoney`, `addMoney` and `subMoney`. Money never touches `number`:
  parsing is a regex, maths is BigInt minor units and formatting groups the
  decimal string by hand. Tested for `0.10 + 0.20`, values past
  `Number.MAX_SAFE_INTEGER`, grouping, and malformed input.
- `src/lib/idempotency.ts`: `useIdempotencyKey` keeps one UUID per form intent
  and only regenerates after success. A failed submit retries with the same
  `Idempotency-Key`, which the mock replays instead of crediting twice.
- `src/lib/poll.ts`: `nextDelay` (2s, 4s, 8s, then 15s) and `usePolling`, which
  checks immediately, keeps going after errors, and stops on success,
  `enabled=false`, `stop()` or unmount. Covered with fake timers.
- `src/features/wallet`: API calls, page-based infinite query, balance card
  (Available and On hold), transaction list (signed amounts, local date/time,
  reference, status tag only for pending/processing/failed), empty/error/retry
  states and a Load more button driven by `pagination.page < totalPages`.
- Top-up form: amount validation through `money.ts`, card method, agent-cash
  method only for agents (with the customer UUID the API requires), disabled
  fields and button while pending, same key on retry, new key on success,
  wallet + activity invalidation, success toast and focus returned to the
  trigger.
- Mock `POST /v1/wallet/top-ups` validates roles/method/customer, records the
  ledger-like history entry, updates the wallet with `addMoney`, and replays a
  stored response for the same idempotency key. A reused key with different
  details returns `TOPUP_IDEMPOTENCY_KEY_REUSED`.
- Error copy now maps `TOPUP_PROVIDER_NOT_CONFIGURED`,
  `TOPUP_AGENT_REQUIRED`, `TOPUP_CUSTOMER_REQUIRED`, `WALLET_NOT_FOUND` and
  `TOPUP_IDEMPOTENCY_KEY_REUSED` to readable i18n messages.
- `Button` now accepts a React 19 `ref` so the page can restore focus.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass (21 files, 77 tests).
- `pnpm --filter @paylink/web build` — pass (codegen + `tsc --noEmit` + Vite).
- Wallet UI tests cover balances, signed activity, card top-up success, amount
  validation, agent-only cash method, agent customer ID, key reuse on retry,
  pending disabling, empty state, load-more and page-tag states.

### Assumptions

- The contract exposes `page`/`limit`, not a cursor, so the infinite query
  advances page numbers. `totalPages === 0` means no next page.
- The contract's `WalletTransaction` has no `direction` field, so the UI derives
  the sign from `type`: `payment` is a debit, every other type is a credit.
  The current API also returns `direction`, but `openapi.json` is the source of
  truth and the UI does not rely on an unspecified field.
- The mock simulates a successful card payment (US-08). The current real API
  rejects card top-ups with `TOPUP_PROVIDER_NOT_CONFIGURED` until a provider is
  configured; the UI shows that server code as a clear message.
- Customers may top up by card; only agents may record `agent_cash`, matching
  the API's role check and required `customerId`.
- Settled entries (`completed`, `posted`) show no status tag; only exceptions
  are tagged, so the list stays calm.

### Known gaps

- Card top-up cannot succeed against the current real API; the frontend handles
  the 422 but the backend needs a payment provider (out of `apps/web` scope).
- Agent cash needs the customer's raw account UUID because there is no customer
  lookup endpoint in the contract.
- `usePolling` is ready but not consumed yet; payment status polling comes with
  the payment screens.
- The wallet transaction `status` is a free string in the contract; unknown
  values render a neutral tag with the raw value.
- Contract drift found while wiring the wallet, so the UI follows
  `openapi.json`: the real history view returns `reason` where the schema
  documents `description` (the UI falls back to a readable type label), and it
  adds `direction`/`currency`, which the schema omits. The real history type
  can also be `fee`, outside the schema's enum; the UI treats unknown types as
  "Transaction". The real top-up response omits `method` and returns
  `currency`; the UI only relies on success, not those fields.
- Top-up responses from the current API return `status: 'completed'` only,
  although the schema also allows `failed`; the UI does not assume failure is
  reported through that field.

### Next step

Connect the payment screens (biller catalog, amount/inputs, inquiry, confirm)
and use `usePolling` for pending payment status. Keep the same money and
idempotency helpers so no flow ever sends a float amount or a duplicate intent.

## Operational note — “registration does not save” report

Investigated before Task 3. At that moment no API or database process was
running: Docker had no containers and nothing listened on `:3000` or `:5432`,
while `apps/web/.env` had `VITE_USE_MOCKS=false`. Registration therefore never
reached an API and nothing could be written.

To use real persistence: `cp .env.example .env`, start the stack with
`docker compose up --build` (API on `:3000`, Postgres on `:5432`, migrations
run by the `migrate` service), then run the web app. Registration is a single
transaction in `RegisterCustomerService` that inserts the account, its wallet
and the audit row, so a successful request does persist.

With `VITE_USE_MOCKS=true` the mock database is intentionally in-memory: a
registered account disappears on reload. That is not database persistence. If
mock registrations should survive reloads, add a storage-backed mock layer as a
separate change.

## Task 4 — Pay a bill: biller, inquiry, review and outcomes (done)

### Done

- `/pay` is one stepped page, no modals: biller → service → catalog inputs
  (plus a user amount for top-up billers) → inquiry review → outcome. The step
  header marks the active step, and Back keeps the selected biller/service.
- `src/features/pay/BillerStep.tsx` loads `GET /v1/billers` and
  `GET /v1/billers/{code}`, lists active services with their amount range, and
  keeps Continue disabled until a service is chosen.
- `src/features/pay/DetailsStep.tsx` renders one field per catalog
  `inputFields` entry (label, required, number, min/max length, regex), inline
  on blur and on submit. Top-up billers also get an amount field validated by
  `money.ts`; bill billers get the amount from the inquiry.
- `POST /v1/payments/inquiries` is called on Continue. `success` opens Review;
  `pending`/`unavailable` explain the state without leaving Details.
- Review shows bill amount, service fee, total and “This price is valid until
  …” using `formatEgp` and `expiresAt`. Nothing is charged before Pay.
- Pay calls `POST /v1/payments` with one `Idempotency-Key` per intent.
  `useIntentKey` creates it during render from `serviceId` + sorted inputs +
  amount + `inquiryId`; double clicks in one frame are ignored by a ref, the
  button is disabled while pending, and retries keep the key. Changing the
  amount or receiving a new inquiry changes the fingerprint and therefore the
  key.
- Expired inquiry on Pay: the page re-runs the inquiry, shows the new total and
  the “price refreshed” notice, requires a second Pay press, and the new
  `inquiryId` produces a new key.
- `PaymentOutcome` covers every status:
  - `COMPLETED` shows reference, amount, fee, total and View payment.
  - `FAILED` and `REFUNDED` show the API reason and “Your money was returned to
    your wallet.”
  - `REJECTED` maps daily limit, amount limit, blocked, too many payments and
    insufficient funds to “Nothing was charged.” plus the request ID.
  - `202`/`UNKNOWN`/`SENT_TO_BILLER` shows “Your payment is being processed.
    Your money is held.” and auto-opens `/payments/:reference` after 1.5s.
    It is never rendered as failed.
  - A network failure shows “We could not confirm your payment…” and Try again
    reuses the same key; no blind retry is offered.
- Mocks now store inquiries and payment replays. `10000001` completes,
  `10000002` fails, `10000003` refunds, `10000098` returns 202 then completes
  after 3s, `10000099` is refused, and top-up amount `9999.00` hits the daily
  limit. A repeated key returns the original response; a reused key with a
  different inquiry returns 409. Successful payments debit the mock wallet
  once, and a 202 sits in `heldBalance` until completion.
- Added `src/pages/PayPage.test.tsx` (12 tests) plus `useIntentKey` tests.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass (22 files, 92 tests).
- `pnpm --filter @paylink/web build` — pass.
- Double click: `sends one request with one key when Pay is double clicked`
  asserts one POST `/v1/payments`, one `Idempotency-Key`, and
  `db.payments.length === before + 1`.
- No JavaScript number in any money path:

  ```
  $ grep -rnE "parseFloat|toFixed|parseInt|[^.]Number\(" \
      src/lib/money.ts src/features/pay src/pages/PayPage.tsx \
      src/mocks/handlers/payments.ts
  no JS number conversion in money paths
  ```

### Assumptions

- The real API currently has no inquiry/payment creation controller (only the
  read endpoints), so the stepped flow is reached with `VITE_USE_MOCKS=true`.
  The checked-in `.env` stays on `false`; use an untracked `.env.local` or the
  inline env to demo it.
- The catalog does not publish a bill-vs-top-up category. `TOPUPNET` is treated
  as the top-up biller and its amount travels as `customerInputs.amount`.
- Two extra magic meters were added beyond the brief so both refund and failed
  outcomes are reachable (`10000002`, `10000003`). A network failure cannot be
  a magic server value; the test replaces the payment handler with an error.
- The mock TOPUPNET maximum was raised to `20000.00` so the documented
  `9999.00` daily-limit case passes client-side amount validation and is
  refused by the payment endpoint. A real catalog may set a lower maximum.
- The 202 redirect waits 1.5s so the held-money message is readable; View
  payment opens the detail page immediately.
- Error `requestId` is the echoed `X-Request-Id`; the UI shows it only for
  rejected payments.

### Known gaps

- `/payments` and `/payments/:reference` are still placeholders. A 202 payment
  correctly lands on the detail route, but that page does not render the
  payment yet.
- Inquiry `422` field errors are shown as one generic form error; they are not
  mapped back onto individual catalog inputs.
- Payment status polling is still not used. The 202 path auto-opens the detail
  page instead of watching it complete.
- The mock wallet is in-memory and resets on reload; wallet effects are for
  demo realism, not ledger correctness.
- No receipt download, saved biller, or “pay again” shortcut yet.

### Next step

Task 5: replace the payment placeholders with the paginated payment history and
the payment-by-reference detail page, then use `usePolling` there for
`UNKNOWN`/`SENT_TO_BILLER` payments so the held-money state resolves without a
manual reload.

## Task 5 — Payments list and live payment detail (done)

### Done

- `src/features/payments/status.ts` is the single status source: `INITIATED`,
  `FUNDS_HELD`, `SENT_TO_BILLER` and `UNKNOWN` are “Processing” on a yellow
  tag; `COMPLETED` is “Paid” green; `FAILED` red; `REFUNDED` gray;
  `REJECTED` “Not accepted” red. Tags always carry text.
  `isFinal` is true for `COMPLETED`, `REJECTED` and `REFUNDED`; `FAILED`
  stays open so polling waits for the refund.
- `/payments` loads `GET /v1/payments` with the contract’s `page`/`limit`
  (there is no cursor), lists biller · service, amount, status tag and date,
  and opens `/payments/:reference` on click. Loading, empty, error/retry and
  “Load more” states are implemented. Biller names come from the biller
  catalog; the service name is humanised from its code because the list
  payment has no service name.
- `/payments/:reference` loads `GET /v1/payments/{reference}` and shows the
  reference in the title with a copy button, the status tag and a
  plain-language explanation, amount, fee, total, biller, service, biller
  reference when present, failure reason, start time and a vertical timeline
  built from the returned `history`.
- Live status: `usePaymentPolling` wraps `usePolling`/`nextDelay`, so it checks
  immediately then at 2s, 4s, 8s and every 15s, for at most ten minutes. It
  stops on a final status, on unmount (the shared timer is cleared) and at the
  deadline, where the page shows “Still processing. You can safely close this
  page; check back later.” The header shows “Updating…” while a check is in
  flight and “Last checked <time>” after each one.
- A status change is announced through an `aria-live` region and invalidates
  both the wallet query and the payments list, so the wallet balance is fresh
  when it is next read.
- `UNKNOWN` uses the required copy: “We are waiting for the biller to confirm.
  Your money is held and will be returned if the payment does not go through.”
  No payment action is suggested for processing payments.
- Mocks: payment details now expose the stored biller reference and derive
  history events for every status; the existing 202 timer still completes the
  payment after 3s, which the detail page polls into “Paid”.
- Tests (26 files, 117 tests): status table, `isFinal`, event labels, the
  2/4/8/15s schedule, stop at final, unmount clears timers, ten-minute limit,
  announce/invalidate only on a real change, already-final no polling,
  list + pagination + empty + error, detail receipt/timeline/copy/not-found,
  live update to Paid with wallet invalidation, and the Task 4 202 payment
  reaching “Paid” on the detail page without a reload.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass (26 files, 117 tests).
- `pnpm --filter @paylink/web build` — pass.
- No stray timer: `usePaymentPolling` test asserts `vi.getTimerCount()` is 0
  after unmount.
- Wallet refresh: the live-update test asserts `invalidateQueries` is called
  with `['wallet']` after the status changes from `SENT_TO_BILLER` to
  `COMPLETED`.
- No JavaScript number in money paths:

  ```
  $ grep -rnE "parseFloat|toFixed|parseInt|[^.]Number\(" \
      src/features/payments src/pages/PaymentsPage.tsx \
      src/pages/PaymentDetailPage.tsx src/mocks/handlers/payments.ts \
      src/mocks/db.ts
  no JS number conversion in payment money paths
  ```

### Assumptions

- The contract exposes `page`/`limit` rather than a cursor, so “Load more”
  advances the page number; no sort parameter exists, so the mock returns
  newest first.
- `FAILED` keeps polling because the payment only fully settles at `REFUNDED`.
  It is tagged red meanwhile, and the explanation says any held money is on its
  way back.
- The list `Payment` has `billerCode`/`serviceCode` but no names, so biller
  names are joined from the catalog and service names are humanised from the
  code. The detail endpoint does return both names.
- “Refreshes the wallet” means invalidating the wallet query; the wallet page
  refetches when it is next mounted or already mounted.
- React 19 is kept, as chosen in Task 1, even though the brief says React 18.

### Known gaps

- The mock detail history is derived from the current status, so it does not
  preserve every intermediate transition (for example a separate
  `FUNDS_HELD` row for a 202 payment). The real API returns the full history.
- Polling uses a fixed ten-minute deadline from the first check, not a
  server-provided deadline.
- No automatic scroll or toast when a payment settles while the user is
  scrolled away; only the aria-live announcement and the tag update.
- Receipt download and pay-again shortcuts are still missing.

### Next step

Task 6: support payment lookup and any admin views, using the existing status
map and timeline so support sees the same explanations as customers.

## Task 6 — Support lookup and admin operations (done)

### Done

- `/support` (support role only) searches `GET /v1/support/payments/{reference}`
  and shows the same status tag and explanation as the customer detail page,
  plus amount, fee, total, biller/service, customer id, the `history` timeline,
  ledger entries (entry type, wallet type, bucket, signed amount and time) and
  notifications (channel, title, time and status tag). An unknown reference
  gets a friendly, non-error message; other failures use the shared error state
  with retry.
- Account actions take a user UUID and a reason, validate them in place, then
  show a two-step inline confirmation before calling
  `POST /v1/support/users/{id}/block` or `.../unblock`. A reason of at least
  three characters is required for blocking. Success and failure are shown in
  the existing `Toast`; the success message masks a phone number to its last
  three digits (`maskPhone`), so the full number never reaches the DOM. No
  `window.confirm`, `alert` or `prompt` is used.
- `/admin` (admin role only) lists the biller catalog and toggles a biller
  inline: disable calls `POST /v1/admin/billers/{id}/disable`, enable calls
  `PATCH /v1/admin/billers/{id}` with `{ isActive: true }`, and the list is
  updated from the returned biller. Each toggle needs an inline confirmation.
- Fee rules come from `GET /v1/admin/fee-rules`. Fixed fees edit
  `fixedAmount`; percentage rules edit the 0–1 rate and `minimumFee`; both
  money fields go through `isValidAmount` from `src/lib/money.ts` and the rate
  has its own 0–1 pattern. Invalid values render field errors and never reach
  the API. A successful `PUT /v1/admin/fee-rules/{id}` shows a visible
  “Saved” status. Tiered rules are displayed read-only.
- Daily totals use the contract’s `GET /v1/admin/reports/daily-totals?date=`
  endpoint, with a date picker, the six totals and the biller breakdown. The
  report exists, so no “known gap” is needed for it.
- Mocks: support block/unblock, admin fee-rule read/write, admin biller
  update/disable, daily totals, and support-only ledger/notification rows on
  payment detail. The mock biller catalog also accepts the admin role. Fee
  rules were added to the seed and to the reset.
- The API client now passes the token that actually failed to
  `notifyUnauthorized`. A late 401 from a request sent with an older token can
  no longer clear a newer session; this removed a real cross-test race.
- Tests (28 files, 125 tests): support search success with history/ledger/
  notifications, friendly not-found, reason required with no block request,
  inline confirmation, masked phone and stored block; admin disable and
  re-enable call the correct endpoints with confirmation, an invalid fixed fee
  is rejected without a `PUT`, a valid fee saves and reports “Saved”; role
  guards now cover customer/support against `/support` and `/admin`, and
  support against `/admin`.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass (28 files, 125 tests).
- `pnpm --filter @paylink/web build` — pass.
- Dialog grep returns no `window.confirm`, `window.alert`, `window.prompt`
  or bare `alert(` in `src`.
- The only JavaScript number conversion in the new code is
  `rateFromInput` in `src/features/admin/api.ts`; it converts a validated
  0–1 rate, never a money amount.

### Assumptions

- The contract has no admin biller list. The screen reads `GET /v1/billers`,
  the only list endpoint, and updates the cached row after a toggle. The mock
  lets an admin read it; the real API currently allows only customer and agent,
  so the screen shows a specific forbidden message there.
- Percentages follow the API (`0..1`, `0.015` means 1.5%), not the brief’s
  example of `1.5`.
- Tiered rules are read-only because the task asked for fixed fee, minimum and
  rate editing; the API still accepts tiered updates.
- Daily totals live on `/admin` as a section rather than a separate route.
- The support detail reuses `PaymentTimeline` and the Task 5 status source, so
  support and customers see the same wording for the same status.

### Known gaps

- With no `GET /v1/admin/billers`, a biller disabled in an earlier session is
  absent from the active catalog and reappears only after the API exposes an
  admin list (or after a direct re-enable). The current session keeps the row
  so both directions can be tested.
- `PATCH /v1/admin/billers/{id}` cannot express a full edit form (name,
  description) here; only the active flag is used.
- The daily totals date is a plain `<input type="date">` and has no “today”
  shortcut or timezone explanation beyond the business-date label.
- Ledger and notification samples come from the mock; their presence and shape
  follow `PaymentDetail`, not a dedicated support contract.

### Next step

Task 7: the final review pass, README/run instructions, and any remaining
accessibility or responsive checks.

## Task 7 — Deployable build and final audit (done)

### Done

- `Dockerfile` is a two-stage build: `node:22-slim` + pnpm compiles the app,
  then `nginx:1.29-alpine` serves `dist`. `VITE_API_URL` and `VITE_USE_MOCKS`
  are build args; Vite inlines them, so changing them needs a rebuild.
- `nginx.conf` listens on 80, enables gzip for text/JS/JSON/SVG, caches
  `/assets/` for a year, sends `Cache-Control: no-cache` for the shell, and
  falls back to `/index.html`, so `/payments/PL-2026-00000042` survives a
  reload. Security headers (`nosniff`, referrer policy) are set. nginx binds
  80 as root because Linux does not allow an unprivileged bind there; worker
  processes run as `nginx`.
- `apps/web/README.md` documents mocks (two commands), the real API, codegen,
  tests, Docker, the compose snippet, folder structure, tokens and known gaps.
  The root compose file was not edited.
- `docs/web-demo.md` contains the click path and magic values for a completed
  payment (`10000001`), refund (`10000003`), hard failure (`10000002`), a 202
  that completes (`10000098`), a rejection (`10000099`), the top-up daily limit
  (`9999.00`), double-click protection and the support/admin demos.
- Accessibility: after Pay, focus moves to the outcome section (`tabIndex=-1`,
  tested in `PayPage.test.tsx`). All inputs still use `Field` or an explicit
  `<label>`; biller/service radios are inside labels; status changes keep the
  existing `aria-live` region on payment detail; tags always carry text, and
  toasts/errors are text plus tone. A keyboard test now covers opening the
  top-up form, closing it with Cancel or Escape, and returning focus to the
  trigger without reopening it.
- Contrast check for tag text (WCAG ratios):

  | Tag | light | dark |
  | --- | --- | --- |
  | gray | 9.47:1 | 9.47:1 |
  | green | 10.01:1 | 10.01:1 |
  | red | 10.03:1 | 10.03:1 |
  | yellow | 10.51:1 | 10.51:1 |
  | blue | 9.47:1 | 9.47:1 |

  Dark mode reuses the light tag surfaces (`--tag-*-bg` and `--on-tag-*-bg` are
  not overridden), so the same ratios apply. No tag token change was needed;
  all are above 4.5:1.
- Performance: support and admin are `React.lazy` routes behind `Suspense`.
  Production build:

  | File | raw | gzip |
  | --- | --- | --- |
  | `index-*.js` | 422.12 kB | 133.26 kB |
  | `index-*.css` | 21.63 kB | 4.50 kB |
  | `SupportPage-*.js` | 7.58 kB | 2.31 kB |
  | `AdminPage-*.js` | 9.22 kB | 2.58 kB |
  | MSW `browser-*.js` (mock builds only, dynamic) | 433.64 kB | 164.70 kB |

  Initial load is about **138 kB gzipped** (shell JS + CSS), under the 200 kB
  target. Support/admin CSS is split too. The MSW chunk is not loaded when
  `VITE_USE_MOCKS=false`.
- Docker verification: `docker build -t paylink-web apps/web` succeeds. A
  container on port 18080 returned 200 for `/`, served `/payments/...` as the
  app shell (byte-identical to `index.html`), sent
  `max-age=31536000` on a hashed asset, gzipped it, returned 404 for a missing
  asset, and sent `no-cache` plus the security headers on `/`.

### Audit

```
$ grep -rnE "parseFloat|toFixed|parseInt|Number\(" src --include='*.ts' --include='*.tsx'
src/pages/PaymentsPage.test.tsx:61:  Number(...page...)        # test pagination
src/features/admin/api.ts:53:      return Number(value)        # 0..1 fee rate
src/mocks/http.ts:83-84:           parseInt(...page/limit...)   # mock pagination

$ grep -rnE "alert\(|confirm\(|prompt\(|localStorage" src
(no matches)

$ grep -rn "console\." src
(no matches)

$ grep -rnE ":\s*any\b|<any>|as any" src
(no matches)

$ grep -rnE "#[0-9a-fA-F]{3,8}\b" src --include='*.css' | grep -v tokens.css
(no matches)
```

No JavaScript number conversion touches money. `Number(value)` in
`src/features/admin/api.ts` is the validated 0–1 percentage rate required by
the API; `parseInt` only parses mock page/limit integers. No dialogs and no
`localStorage`; the token stays in memory and `sessionStorage`.

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass, 28 files / 126 tests.
- `pnpm --filter @paylink/web build` — pass.
- Dependencies were checked by hand against imports; all runtime dependencies
  are used (`@nestjs/observe-browser`, TanStack Query, `openapi-fetch`, React,
  React Router) and every dev dependency supports lint, test, codegen or build.

### Assumptions

- The Docker build context is `apps/web`, as the requested compose snippet
  says. There is no workspace lockfile inside that context, so the image
  resolves from `package.json` (`pnpm install --no-frozen-lockfile`).
- Port 80 forces a root nginx master; workers are unprivileged. A fully
  non-root image would listen on 8080 and change the requested port mapping.
- `VITE_API_URL` is the URL the browser can reach. The API must allow the web
  origin (`http://localhost:8080` in the compose snippet) through CORS.
- Tag surfaces stay light in dark mode by design; that keeps every tag pair
  above 9:1.

### Known gaps

- A full screen-reader session was not run. The keyboard check covered tab
  order and labels on login/top-up and was backed by DOM/source inspection and
  component tests; there is no automated browser E2E or axe suite.
- Non-tag contrast findings were left unchanged to keep the brief's palette:
  accent link text on white is 3.88:1, muted text on `--bg-subtle` is 4.22:1,
  and dark-mode `--success`/`--danger` text is 3.41:1/3.85:1. The tag tokens
  themselves pass.
- The Docker image resolves dependencies without a lockfile, so two builds can
  pick different patch versions. Using the repo root as build context would
  allow the lockfile but would not match `build: apps/web`.
- nginx does not set a Content-Security-Policy. Adding one needs care for the
  Observe script and MSW service worker.
- The dev mock DB resets on every full reload, so reloading an authenticated
  deep link signs the demo user out (the stored mock token is gone). This is
  expected in mock mode but is surprising during a demo.

### Next step

None required for Task 7. For a future task, add a real API-backed demo
environment, a CSP, and a browser E2E/axe smoke test.

## Task 8 — Public landing page (done)

### Done

- Added a lazy `/` route, `LandingRoute`, outside the app shell: anonymous
  visitors see the landing page; signed-in users go to `homeForRole`.
- Built the public page: hero with an aria-hidden HTML/CSS payment preview, how
  it works, bills, reliability, agents, FAQ and footer. The header has anchor
  navigation, a ghost Log in link, a primary Get started link and a mobile menu.
- Copy is in `src/i18n/landing.en.ts`; bills use generic names only and the
  reliability statements match the system's actual behaviour.
- Updated `index.html` with the page title, description, light/dark
  `theme-color` values and an inline SVG favicon.
- Added `landing.css` using design tokens only. No gradients, shadows, images,
  external fonts or new dependencies.
- The FAQ uses native `<details>`/`<summary>`, with an explicit Enter/Space
  handler because jsdom does not synthesise summary activation. Chrome was used
  to confirm the handler does not toggle twice.
- Tests: 7 landing tests plus updated root routing expectations; total 29 files
  and 133 tests.

### Verification

- `pnpm --filter @paylink/web lint` — pass.
- `pnpm --filter @paylink/web test` — pass, 29 files / 133 tests.
- `pnpm --filter @paylink/web build` — pass.
- Build sizes: `LandingPage` JS 9.12 kB (2.65 kB gzip) and CSS 6.35 kB
  (1.50 kB gzip), about 4.15 kB gzip for the landing route. Initial `index` JS
  is 133.33 kB gzip and its CSS is 4.50 kB gzip.
- 360px and 1200px checked in headless Chrome over `vite preview`:
  `scrollWidth === clientWidth` at both widths, one h1 (30px at 360px, 40px at
  1200px), mobile menu visible and desktop nav visible at the right widths.
  The menu opened with Enter, Tab moved to "How it works", and Escape closed it
  and returned focus to the Menu button.
- Dark mode checked through CDP `prefers-color-scheme: dark`: body
  `rgb(25, 25, 25)`, text `rgb(230, 230, 228)`, card border `rgb(47, 47, 47)`,
  with no horizontal overflow.
- FAQ opened and closed with both Enter and Space in Chrome.
- Contrast (computed): muted text on `--bg` 4.56:1 light / 6.25:1 dark, primary
  buttons 4.53:1, tag text 9.47:1, agents body on `--bg-subtle` 12.26:1.
- `grep -rnE "#[0-9a-fA-F]{3,8}\b" src --include='*.css' | grep -v tokens.css`
  returns nothing. Task 8 made no `package.json` changes.

### Assumptions

- Signed-in `/` uses `homeForRole`, so support and admin users go to `/support`
  and `/admin`; customers and agents go to `/wallet`.
- The register page cannot create agents or read `?role=agent`, so the agents CTA
  points to `/register` and the gap is listed below.
- The preview amounts are strings in `landing.en.ts`; the total is computed with
  `addMoney` and every amount is rendered through `formatEgp`.
- The inline favicon uses `rgb(...)` and `white`, so it does not add a hex colour
  outside `tokens.css`.

### Known gaps

- "Register as an agent" lands on the customer registration page. Agent accounts
  are seeded or created by an administrator in this demo.
- No visual regression or full browser E2E suite; the checks above were one-off
  CDP runs against `vite preview`. No screen-reader session was run.
- The global accent link colour remains 3.88:1 in the signed-in app. Landing
  footer links use `--text-muted` so the public page meets 4.5:1.
- Mock mode still resets its database on a full reload.

### Next step

None required for Task 8. A future task could add a real agent-invite flow and
replace the one-off browser checks with a Playwright/axe smoke test.
