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

TASK 4: The pay-a-bill flow at /pay. Prompts 1 to 3 are done (use money.ts, useIdempotencyKey, the API client and mocks).

FLOW (single page, stepped, no modals)
1. Choose biller (list from GET /v1/billers) and service.
2. Fill the required input fields. Render fields dynamically from the catalog (label, required, regex); show inline validation. For top-up billers the amount is entered by the user (validate with money.ts); for bill billers the amount comes from the inquiry.
3. Review: call POST /v1/payments/inquiries. Show bill amount, service fee and total (formatEgp). Show "This price is valid until <time>" if expiresAt exists. If the inquiry has expired when the user clicks Pay, re-run the inquiry, show the new total and ask for confirmation again (this also creates a new idempotency key).
4. Pay: POST /v1/payments with the Idempotency-Key header.

IDEMPOTENCY RULES (critical)
- One key per payment intent. Fingerprint = serviceId + sorted input fields + amount + inquiryId. The key is created when the user reaches Review and stays the same for any retry or double click of "Pay".
- A new key only when the fingerprint changes or the user starts a new payment.
- Disable the Pay button while the request is in flight (and ignore a second click in the handler too).
- Never generate a key inside the click handler.

OUTCOME VIEW (component PaymentOutcome), by API result
- COMPLETED: success view with reference, amount, fee, total, "View payment".
- FAILED or REFUNDED: reason text from the API, plus "Your money was returned to your wallet".
- REJECTED: plain-language reason (daily limit, amount limit, account blocked, too many payments, insufficient funds); say that nothing was charged.
- HTTP 202 or UNKNOWN or SENT_TO_BILLER: "Your payment is being processed. Your money is held." and a link to /payments/:reference (navigate there automatically). Never show "failed" for these.
- Network error on Pay: "We could not confirm your payment. Check Payments before trying again, it may still be processing." Do NOT offer a blind retry with a new key; a retry button must reuse the same key.
- Map error codes with userMessage(); show requestId in small muted text.

MOCKS: extend the MSW handlers so each outcome can be triggered by the input value: meter "10000001" completes, "10000098" returns 202 then completes after a few seconds, "10000099" is refused, amount "9999.00" is rejected for the daily limit, and a repeated Idempotency-Key returns the original response without creating a second payment (count payments in the mock state).

TESTS
- renders dynamic fields and validates; review shows amount, fee, total; double click sends ONE request and one key; changing the amount creates a new key; each outcome view; 202 navigates to the detail page; expired inquiry triggers re-inquiry with a new key; network error keeps the same key on retry.

DEFINITION OF DONE
[ ] lint, test and build pass
[ ] The mock payment count stays at 1 after a double click (show the test)
[ ] All five outcomes are reachable with the magic values above
[ ] No JavaScript number is used for money (grep output pasted)