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

TASK 5: Payments list and payment detail with live status. Prompts 1 to 4 are done.

DO
1. Status mapping in src/features/payments/status.ts (single source): 

   INITIATED, FUNDS_HELD, SENT_TO_BILLER, UNKNOWN -> label "Processing", yellow tag
   COMPLETED -> "Paid", green; FAILED -> "Failed", red; REFUNDED -> "Refunded", gray; REJECTED -> "Not accepted", red.
   Tags always show text, never color alone. isFinal(status) = COMPLETED, REJECTED, REFUNDED (FAILED is shown as final-ish for display but treat it as "refund pending" until REFUNDED if the API says so).
2. /payments: list (GET /v1/payments, cursor "Load more"), rows show biller/service, amount, status tag, date; click opens detail. Empty and error states.
3. /payments/:reference: title with the reference (with a copy button), a status tag, a short plain-language explanation for each status, amount, fee, total, biller reference when present, and a simple vertical timeline of state changes if the API returns them.
4. Live updates: while the payment is not final, poll GET /v1/payments/{reference} using usePolling and nextDelay (2s, 4s, 8s, then 15s) for at most 10 minutes; stop on a final status or when the page unmounts. Show a small "Updating..." indicator and a "Last checked" time. When the status changes, announce it with aria-live and refresh the wallet queries.
5. For UNKNOWN show: "We are waiting for the biller to confirm. Your money is held and will be returned if the payment does not go through." Never suggest paying again.
6. After 10 minutes of polling, show "Still processing. You can safely close this page; check back later." and stop.

TESTS (fake timers)
- status mapping table; polling backoff schedule; polling stops at final status; stops on unmount; stops at the time limit; list pagination; 202 payment from prompt 4 ends on the "Paid" view without a page reload.

DEFINITION OF DONE
[ ] lint, test and build pass
[ ] No stray timers after unmount (test proves it)
[ ] Wallet balance refreshes after a status change