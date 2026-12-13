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

TASK 6: Minimal support and admin screens. Prompts 1 to 5 are done. Keep it small; this is the first thing to cut if time is short.

SUPPORT (/support, role support only)
1. Search by payment reference (single input). Show: payment summary and status tag, a state history timeline, ledger entries (type, bucket, signed amount, time), and notifications (channel, status such as SENT or UNDELIVERED). Use GET /v1/support/payments/{reference}. Not found shows a friendly message.
2. Block and unblock an account: input for user id, a REQUIRED reason, then a two-step inline confirmation (a confirm button revealed in the page; do not use window.confirm or alert). Show the result in a toast.
3. Mask phone numbers in any list (show last 3 digits only).

ADMIN (/admin, role admin only; minimal)
1. Billers list with an enable/disable toggle (confirm inline). Changes call the admin endpoints and refresh the list.
2. Fee rules: show each rule's values and allow editing money-like values (fixed fee, minimum, rate as strings) with money.ts validation and a visible "saved" confirmation. Percentages are strings like "1.5".
3. Daily totals page only if the API exposes it; otherwise skip and list it under Known gaps.

TESTS
- support search success and not found; block requires a reason; role guards for both pages; admin toggle calls the right endpoint; invalid fee value is rejected.

DEFINITION OF DONE
[ ] lint, test and build pass
[ ] Customers cannot reach /support or /admin; support cannot reach /admin
[ ] No browser dialogs (grep for alert(, confirm(, prompt( and report)