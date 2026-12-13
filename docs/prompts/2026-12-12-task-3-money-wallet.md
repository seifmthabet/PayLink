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

TASK 3: Core money/idempotency/polling libraries, then the wallet screens. Prompts 1 and 2 are done.

PART A: libraries (write and test these first, TDD)
1. src/lib/money.ts, string-only (no Number/parseFloat anywhere):
   - isValidAmount(s): /^\d+(\.\d{1,2})?$/ and greater than zero
   - normalize(s): "5" -> "5.00", "5.5" -> "5.50"
   - formatMoney(s): "1234567.89" -> "1,234,567.89" (always 2 decimals); formatEgp(s) adds " EGP"
   - compareMoney(a, b): -1/0/1 by comparing integer parts (strip leading zeros, compare length then digits) and then decimals
   - addMoney(a, b) and subMoney(a, b) on strings via integer piasters carried in BigInt (BigInt is allowed; Number is not)

   Tests: "0.00", "0.01", "10000.00", "1234567.89", rejects "1.234", "-5", "abc", "", ".5"; compare "9.99" vs "10.00"; add "0.10" + "0.20" = "0.30".
2. src/lib/idempotency.ts: hook useIdempotencyKey(intentFingerprint: string) returns {key, reset}. It creates a UUID once, keeps it while the fingerprint is unchanged, and creates a NEW one when the fingerprint changes or reset() is called. Tests with rerender.
3. src/lib/poll.ts: pure helper nextDelay(attempt) with schedule 2s, 4s, 8s, then 15s; and a usePolling hook (enabled flag, stops after maxMs, cleans up on unmount). Tests with fake timers.

PART B: wallet feature (src/features/wallet)
1. Wallet page (/wallet): page title, two large numbers "Available" and "Held" (formatEgp, tabular figures, held muted), actions "Top up".
2. Transaction history: list of rows (reason, signed amount colored with success/danger tokens, date, optional status tag), cursor pagination with a "Load more" button (useInfiniteQuery), empty state, error state with retry.
3. Top-up: a simple form (amount, method select: "Simulated card" or "Agent cash"), uses useIdempotencyKey with fingerprint = method + amount, disables submit while pending, invalidates wallet queries on success, shows a toast. Validate amount with money.ts.
4. Role note: agents also see the wallet page.