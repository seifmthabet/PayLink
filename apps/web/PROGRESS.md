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
