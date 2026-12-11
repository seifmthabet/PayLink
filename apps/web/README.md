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

## Scripts

| Script | Purpose |
| --- | --- |
| `dev` | Vite dev server |
| `build` | Type-check (`tsc --noEmit`) then production build |
| `preview` | Preview the production build |
| `lint` | ESLint (flat config) |
| `test` | Vitest + React Testing Library (jsdom) |
| `test:watch` | Vitest watch mode |
| `codegen` | Placeholder until `openapi.json` exists |

## Layout

- `src/components/` — design-system components, each with a co-located test.
- `src/pages/` — placeholder routes, including `/design` (kitchen sink).
- `src/styles/tokens.css` — colour tokens for light/dark. **No raw colours
  outside this file.**
- `src/styles/base.css` — reset, typography, focus ring, helpers.
- `src/i18n/en.ts` — every UI string.

## Environment

Only two variables are supported, and neither is a secret:

```dotenv
VITE_API_URL=http://localhost:3000
VITE_USE_MOCKS=true
```

Mocks (MSW), TanStack Query and the OpenAPI client arrive with the first API
milestone; this stage renders static placeholders only.
