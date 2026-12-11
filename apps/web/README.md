# @paylink/web

Web interface for PayLink (bill payments and wallet). University project; the
UI is intentionally small and demo-first.

## Run

From the repository root:

```sh
pnpm install
cp apps/web/.env.example apps/web/.env
pnpm --filter @paylink/web dev
```

Vite serves the app on `http://localhost:5173`; the root `pnpm dev` also starts
it. Node 24 or newer is required by the workspace.

With `VITE_USE_MOCKS=true`, a service worker answers API requests from
`src/mocks`. Verify it was registered once in the browser console. The same
handlers run under MSW's Node server in Vitest.

## Seed accounts (mocks only)

Password for every seed account: `password123`.

| Email | Role |
| --- | --- |
| `customer@example.com` | customer |
| `agent@example.com` | agent |
| `support@example.com` | support |
| `admin@example.com` | admin |

Registration always creates a customer with an empty wallet.

## Scripts

| Script | Purpose |
| --- | --- |
| `dev` | Vite dev server (runs codegen first) |
| `build` | Codegen, type-check (`tsc --noEmit`), production build |
| `preview` | Preview the production build |
| `lint` | ESLint (flat config) |
| `test` | Codegen, then Vitest + React Testing Library (jsdom) |
| `test:watch` | Vitest watch mode |
| `codegen` | `openapi-typescript` → `src/api/schema.d.ts` |

## API

- `openapi/openapi.json` is the API source of truth for codegen. It is a
  mechanical JSON conversion of the repository's real `docs/openapi.yaml`
  (3.1 spec) — not an invented stand-in.
- `src/api/schema.d.ts` is generated and git-ignored. Run `pnpm codegen` after
  changing `openapi/openapi.json`; `dev`, `build` and `test` also run it first.
- `src/api/client.ts` is an `openapi-fetch` client. It reads `VITE_API_URL`,
  sends `Authorization: Bearer <token>` when signed in, adds a UUID
  `X-Request-Id`, and applies a 15s timeout.
- `src/api/errors.ts` turns responses into `AppError` (status, code, request ID)
  or `NetworkError` (failed/timeout). `userMessage` maps codes to i18n copy.
- A 401 on a request that carried a token clears the session and redirects to
  `/login`.
- TanStack Query never retries 4xx responses and retries other failures once.

## Auth and routing

- `AuthProvider` keeps the token in memory and `sessionStorage`; the user is
  restored on reload through `GET /v1/auth/me`.
- `/login` and `/register` are the only public routes.
- Customer/agent: `/wallet`, `/pay`, `/payments`, `/payments/:reference`.
- Support: `/support`. Admin: `/admin`. `/design` is an authenticated kitchen
  sink and is deliberately not in the sidebar.
- Log out from the account block at the bottom of the sidebar.

## Layout

- `src/api/` — generated types, client, error mapping, query client.
- `src/features/auth/` — session, provider, guards, role routes, auth pages.
- `src/mocks/` — MSW handlers and in-memory seed data.
- `src/components/` — design-system components, each with a co-located test.
- `src/pages/` — placeholder role pages.
- `src/styles/tokens.css` — colour tokens for light/dark. **No raw colours
  outside this file.**
- `src/styles/base.css` — reset, typography, focus ring, helpers.
- `src/i18n/en.ts` — every UI string, including API error copy.

## Environment

Only two variables are supported, and neither is a secret:

```dotenv
VITE_API_URL=http://localhost:3000
VITE_USE_MOCKS=true
```
