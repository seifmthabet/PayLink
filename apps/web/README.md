# @paylink/web

The PayLink web interface: a small, Notion-like document UI for a bill-payment
and wallet backend. It covers sign-in, wallet top-up, paying a bill, payment
history and detail, a support lookup/account-actions screen, and an admin screen
for billers, fee rules and daily totals. It is a university project, so the UI
is deliberately small and demo-ready rather than exhaustive.

- Stack: Vite, React, TypeScript (strict), React Router, TanStack Query,
  `openapi-typescript` + `openapi-fetch`, plain CSS variables, Vitest + React
  Testing Library, MSW.
- Money is a decimal string such as `"350.00"`; all formatting and comparison
  goes through `src/lib/money.ts`.
- API types are generated from `openapi/openapi.json`, which mirrors the
  repository's API contract.

## Run with mocks (two commands)

From the repository root:

```sh
pnpm install
VITE_USE_MOCKS=true pnpm --filter @paylink/web dev
```

Open `http://localhost:5173`. MSW starts in the browser and answers every API
call from `src/mocks`; data resets on reload.

Mock accounts, password `password123`:

| Email | Role |
| --- | --- |
| `customer@example.com` | customer |
| `agent@example.com` | agent |
| `support@example.com` | support |
| `admin@example.com` | admin |

## Run against the real API

Create `apps/web/.env` (never commit it):

```dotenv
VITE_API_URL=http://localhost:3000
VITE_USE_MOCKS=false
```

Then run the API and the web app:

```sh
pnpm --filter api dev
pnpm --filter @paylink/web dev
```

For a complete real-service demo with the database, broker, mock billers,
migrations and worker, use the root README's `./scripts/demo-up.sh` path and
open `http://localhost:8080` instead.

`VITE_API_URL` must be the URL the **browser** can reach, not a container
hostname. The API must allow the web origin (`http://localhost:5173` in dev,
`http://localhost:8080` when using the Docker image) through CORS, including
the `Authorization`, `Idempotency-Key` and `X-Request-Id` headers.

A real API needs a configured card top-up provider; otherwise card top-ups are
rejected with `TOPUP_PROVIDER_NOT_CONFIGURED`. The mocks always simulate card
success.

## Docker

Build the image from the web app directory:

```sh
docker build -t paylink-web apps/web
docker run --rm -p 8080:80 paylink-web
```

Open `http://localhost:8080`. The container serves the built `dist` through
nginx with SPA fallback, so reloading a deep link such as
`/payments/PL-2026-00000042` returns `index.html` instead of a 404. Hashed files
under `/assets` are cached for a year; `index.html` is never cached.

`VITE_API_URL` is a **build-time** value. Vite inlines it into the bundle, so
changing it requires rebuilding the image:

```sh
docker build \
  --build-arg VITE_API_URL=http://localhost:3000 \
  -t paylink-web apps/web
```

The default image uses `http://localhost:3000` and `VITE_USE_MOCKS=false`.
Pass `--build-arg VITE_USE_MOCKS=true` for a mock-only demo image.

### Compose snippet

Add this service to the root compose file; the root file is intentionally not
edited here:

```yaml
  web:
    build:
      context: apps/web
      args:
        VITE_API_URL: http://localhost:3000
    ports:
      - "8080:80"
    depends_on:
      - api
```

`depends_on` only controls start order; nginx starts even if the API is still
booting. Because the UI calls the API from the user's browser, the API must
allow `http://localhost:8080` and the build argument must remain a host-visible
URL.

## Scripts

| Script | Purpose |
| --- | --- |
| `dev` | Codegen, then the Vite dev server |
| `build` | Codegen, `tsc --noEmit`, production build |
| `preview` | Serve the production build locally |
| `lint` | ESLint, flat config |
| `test` | Codegen, then Vitest + React Testing Library (jsdom) |
| `test:watch` | Vitest in watch mode |
| `codegen` | `openapi-typescript openapi/openapi.json -o src/api/schema.d.ts` |

`src/api/schema.d.ts` is generated and git-ignored. `dev`, `build` and `test`
run codegen first, so a fresh checkout needs no extra step.

## Folder structure

```text
apps/web
├── Dockerfile             multi-stage build + nginx runtime
├── nginx.conf             SPA fallback, gzip, asset caching
├── openapi/openapi.json   API contract used for codegen
├── public/                favicon and the MSW service worker
└── src
    ├── api/               generated schema, client, errors, query client
    ├── components/        design-system primitives (Button, Field, Tag, …)
    ├── features/
    │   ├── admin/         biller toggle, fee rules, daily totals
    │   ├── auth/          session, provider, guards, login/register
    │   ├── pay/           stepped biller → details → review → outcome
    │   ├── payments/      history, detail, timeline, status mapping
    │   ├── support/       lookup, ledger/notifications, block/unblock
    │   └── wallet/        balances, activity, top-up
    ├── i18n/en.ts         every UI string
    ├── lib/               money, idempotency, polling helpers
    ├── mocks/             MSW handlers and in-memory seed data
    ├── pages/             route-level pages
    └── styles/            tokens.css and base.css
```

## Design tokens

`src/styles/tokens.css` is the only file with raw colours. Components use the
same token names in light and dark:

- Surfaces: `--bg`, `--bg-subtle`, `--bg-hover`, `--border`
- Text: `--text`, `--text-muted`
- Actions and feedback: `--accent`, `--danger`, `--success`, `--warning`
  plus their `--on-*` foregrounds
- Tags: `--tag-{gray,green,red,yellow,blue}-bg` and matching `--on-tag-*-bg`
- Shape and spacing: `--radius*`, `--space-*`, `--content-width` (760px),
  `--sidebar-width`, `--font-sans`

Light/dark switching uses `prefers-color-scheme`; there is no theme toggle.
All CSS uses logical properties (`margin-inline`, `padding-block`, …) so an RTL
locale can be added later.

## Tests and audit

```sh
pnpm --filter @paylink/web lint
pnpm --filter @paylink/web test
pnpm --filter @paylink/web test:e2e
pnpm --filter @paylink/web build
```

Tests use MSW's Node server, one reset per test, and cover auth guards, money
parsing, wallet, the full pay flow (including idempotency and a 202 payment),
history/detail polling, support and admin screens. Playwright browser tests live
in `e2e/`; by default they run the built web app with MSW enabled. Set
`VITE_USE_MOCKS=false` and `VITE_API_URL` to exercise the UI against a running
API.

## Known gaps

- React 19 is installed, although the original brief said React 18. Task 1
  chose React 19 and the app is tested on it.
- There is no admin biller-list endpoint in the contract. `/admin` reads the
  active public catalog, so a biller disabled in an earlier session is missing
  from the list until the API exposes an admin listing.
- Fee rules can edit fixed amounts and percentage rates; tiered rules are
  read-only in the UI.
- Daily totals use a plain `<input type="date">`.
- The Playwright browser suite is present, but the default setup uses MSW and
  does not verify every real-service integration path. Run it with
  `VITE_USE_MOCKS=false` against the local stack for backend-connected browser
  coverage.
- There is no visual-regression suite. The root README documents the local demo
  startup; no separate `docs/web-demo.md` guide is maintained.
- Production has no runtime configuration: changing the API URL needs a
  rebuild because Vite inlines `VITE_API_URL`.
