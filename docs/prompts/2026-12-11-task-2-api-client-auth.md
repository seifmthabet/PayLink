CONTEXT
You are a senior frontend engineer building the web interface of PayLink, a bill-payment and wallet backend (university project). The backend is graded, not the UI, so keep the UI small, correct and demo-ready. Be honest in reports: say what works and what does not.

- Roles: customer, agent, support, admin. Currency EGP. Money is ALWAYS a decimal string like "350.00" (never a JavaScript number).
- Repo: Turborepo + pnpm monorepo. You work only in apps/web (package @paylink/web). Do not edit other apps.
- Stack (fixed): Vite, React 18, TypeScript strict (no "any"), React Router, TanStack Query, openapi-typescript + openapi-fetch, plain CSS with variables (NO UI framework), Vitest + React Testing Library, MSW for mocks. Ask before adding any other dependency.
- API source of truth: openapi.json. Never invent endpoints or fields that are not in it; list assumptions instead.
- Config: VITE_API_URL, VITE_USE_MOCKS only. No secrets in the repo.

DESIGN DIRECTION: minimal, Notion-like (inspired by, not a copy; no Notion assets)
- Calm document-like pages, content column max about 760px, left sidebar (collapsible on mobile), lots of whitespace.
- Flat: no gradients, no heavy shadows, 1px soft borders, 4 to 6px radius.
- Large page titles (about 32px, semibold); small muted section headings; lists as simple rows with hover background; borderless tables with thin row dividers.
- Status = small tinted "tag" pills. One primary button, the rest ghost. Soft inputs with a clear focus ring.
- System font stack, 15px body, tabular numbers for money. Light and dark via prefers-color-scheme using the same tokens. Use logical CSS properties (RTL later). All UI strings in src/i18n/en.ts.
- Tokens (src/styles/tokens.css; use only these):

  light: --bg #ffffff; --bg-subtle #f7f6f3; --bg-hover #efeeeb; --text #37352f; --text-muted #787774; --border #e9e9e7;
         --accent #2383e2; --danger #e03e3e; --success #0f7b6c; --warning #cb912f
  tags:  --tag-gray-bg #e3e2e0; --tag-green-bg #dbeddb; --tag-red-bg #ffe2dd; --tag-yellow-bg #fdecc8; --tag-blue-bg #d3e5ef
  dark:  equivalents (bg about #191919, text about #e6e6e4, border about #2f2f2f).

GLOBAL RULES
1. Money: never use parseFloat, Number(), toFixed or arithmetic on amounts. Validate with /^\d+(\.\d{1,2})?$/. All formatting/comparison goes through src/lib/money.ts.
2. Quality: files under about 200 lines, one component per file, semantic HTML, labelled inputs, visible focus, loading/empty/error states, works at 360px width, no console errors.
3. Workflow: (a) read apps/web/PROGRESS.md and the git log first (it may not exist yet), (b) reply with a short plan (under 12 lines) and at most 3 blocking questions, otherwise state assumptions and proceed, (c) run lint, test and build after each stage and fix failures, (d) small Conventional Commits (feat(web): ...), naming the AI tool in the body when you wrote more than half, (e) at the end append to apps/web/PROGRESS.md: done, assumptions, known gaps, next step.
4. Final report format: summary (5 lines), files added, how to run, definition-of-done table (pass/fail), assumptions, known gaps, the 3 riskiest places for a human to read line by line.


TASK 2: Generated API client, mock server and authentication. Prompt 1 is already done.

DO
1. OpenAPI: put the spec at apps/web/openapi/openapi.json. If no real spec was provided, write a minimal one from the draft below and tell me clearly that it is a stand-in. Implement the codegen script (openapi-typescript -> src/api/schema.d.ts; generated output is git-ignored; document the command).
2. src/api/client.ts: openapi-fetch client with baseUrl from VITE_API_URL; middleware that adds "Authorization: Bearer <token>" when logged in, and a "X-Request-Id" header (UUID).
3. Error handling in src/api/errors.ts: map responses to AppError {status, code, message, requestId}. Separate NetworkError (fetch failed/timeout). One function userMessage(error) maps known codes to friendly text from i18n and falls back to a generic message. On 401: clear the session and redirect to /login.
4. MSW (src/mocks): handlers matching the OpenAPI with in-memory state (users with roles, wallet balances, billers catalog with input fields, payments). Enabled when VITE_USE_MOCKS=true (browser worker) and always in tests (node server). Seed users: customer@example.com, agent@example.com, support@example.com, admin@example.com (password "[redacted demo password]" in mocks only).
5. Auth feature (src/features/auth): Register and Login pages (use the Field/Button components), AuthProvider (token in memory plus sessionStorage), useAuth hook, RequireAuth and RequireRole route guards, logout in the sidebar user menu.
6. Sidebar items by role: customer/agent: Wallet, Pay a bill, Payments; support: Support; admin: Admin. Wire real routes with guards.
7. TanStack Query provider with sensible defaults (no retry on 4xx).

TESTS
- login success and failure message; register validation; guard redirects an anonymous user to /login; a customer cannot open /support; 401 clears the session; userMessage mapping; network error vs API error.

 API [openapi.yaml](docs/openapi.yaml) 

DEFINITION OF DONE
[ ] lint, test and build pass
[ ] With VITE_USE_MOCKS=true I can register, log in, see role-based sidebar items, and log out
[ ] No token is ever logged; token is only in memory and sessionStorage
[ ] Changing the OpenAPI file and running codegen updates the types