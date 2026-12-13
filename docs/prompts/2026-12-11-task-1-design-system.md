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

TASK 1: Scaffold apps/web and build the design system. No API calls yet.

DO
1. Create apps/web with Vite + React + TypeScript (strict). Add ESLint, Vitest + React Testing Library (jsdom), and scripts: dev, build, preview, lint, test, codegen (codegen can be a placeholder that prints a message for now).
2. Add .env.example (VITE_API_URL=http://localhost:3000, VITE_USE_MOCKS=true), .gitignore entries, a short README.
3. Styles: src/styles/tokens.css (light and dark tokens exactly as listed) and base.css (reset, typography, focus ring, tabular numbers helper class .money).
4. Components in src/components, each with a small test: Layout (sidebar + content area, mobile collapse via a menu button), Sidebar (items passed as props, active link state), PageTitle, Button (variants: primary, ghost, danger; loading state that disables itself), Field (label, input, hint, error text, aria-describedby), Tag (tones: gray, green, red, yellow, blue), EmptyState, ErrorState (message + retry button), Spinner, Toast (aria-live).
5. Router skeleton (React Router) with placeholder pages: /login, /register, /wallet, /pay, /payments, /payments/:reference, /support, /admin, /design.
6. /design page: a kitchen-sink view of every component in all variants, so I can check light and dark themes visually.
7. src/i18n/en.ts with the strings used so far.

CONSTRAINTS
- No UI framework, no CSS-in-JS, no icon library (use a few inline SVGs or emoji).
- Do not write feature logic.

DEFINITION OF DONE
[ ] pnpm --filter @paylink/web lint, test and build pass
[ ] /design shows all components, correct in light and dark, usable at 360px
[ ] Sidebar collapses on mobile and is keyboard operable
[ ] Only token colors are used in CSS (grep for hex codes outside tokens.css and report)