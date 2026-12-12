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
