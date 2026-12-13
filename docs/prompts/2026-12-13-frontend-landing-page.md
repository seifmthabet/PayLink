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

PROMPT LOGGING (required, do this in every session)

Keep the team's prompt log at docs/prompt-log.md (repo root). It is a graded deliverable, so it must be accurate and must never be rewritten.

1. Create the file if it does not exist, with exactly this header:

   # Prompt log

   | Date | Author | Stage | Tool and model | Prompt | Summary of answer | Verdict (accepted, fixed, rejected) and why |
   |---|---|---|---|---|---|---|

2. At the END of the session (after your final report), append ONE row per instruction the human gave you in this session (group tiny follow-ups such as "fix typo" into the row of the task they belong to).
   - Date: today's date from the `date` command (YYYY-MM-DD).
   - Author: "Saif Mohammed".
   - Stage: "Frontend" plus the task, for example "Frontend: landing page".
   - Tool and model: the name of the tool and model you are running as, only if you actually know it; otherwise "Saif Mohammed". Never guess.
   - Prompt: the human's prompt verbatim. If it is longer than 15 lines, save the full verbatim text to docs/prompts/<date>-<slug>.md and put a relative link plus a one-line gist in the cell.
   - Summary of answer: 2 to 3 factual lines: what you produced, what you could not do, what you assumed. No marketing language and no self-praise.
   - Verdict: write exactly "Pending: human to fill (accepted, fixed or rejected) and why". You may add "Review closely: <file or function>" for up to 3 places where you are least sure. Do NOT mark your own work as accepted.
3. Rules:
   - Append only. Never edit, reorder or delete existing rows.
   - Keep the table valid Markdown: replace "|" inside cells with "\|", and use <br> for line breaks.
   - Never put secrets, tokens, passwords or real personal data in the log or in saved prompts.
   - Commit the log (and any docs/prompts files) in a separate commit: "docs(prompt-log): add entries for <task>" with a body line naming the AI tool.
4. Mention in your final report that the log was updated and list the rows you added.

TASK 8: Build the public landing page at "/" for PayLink. Prompts 1 and 2 are done (design system, router, auth). This page is optional polish, so keep it small and fast.

PURPOSE
Explain PayLink in 30 seconds to a first-time visitor and send them to Register or Login. It is a university demo project, so it must be honest: no invented numbers, testimonials, partner logos, licences or security claims.

WHAT TO BUILD

1. Public layout (no sidebar): sticky top bar with the PayLink wordmark (text, not an image), anchor links "How it works", "Bills", "For agents", "FAQ", a ghost "Log in" button and a primary "Get started" button. On mobile the links collapse into a menu button (keyboard operable).
2. Sections, in order (each a calm document-style block, content max about 760px, generous spacing):

   a. Hero: one h1, one supporting sentence, two buttons (Get started -> /register, Log in -> /login). Under it a static, flat "product preview" built with HTML and CSS only (no images): a small card showing "Electricity bill, 350.00 EGP, service fee 2.50 EGP, total 352.50 EGP, [Pay]" and a "Processing" tag. It is decorative and aria-hidden.
   b. How it works: 3 numbered steps: 1) Add money to your wallet, 2) Look up your bill and see the full price first, 3) Pay and get a receipt.
   c. Bills you can pay: simple rows with an emoji and a short line each: Electricity, Water, Mobile top-up, Internet. Use generic names only (no real company or brand names, no logos).
   d. Why it is reliable: 3 to 4 plain, true statements about this system: "You see the fee and total before you pay", "Paying twice by accident only charges you once", "Money is held until the biller confirms, and returned if the payment fails", "You get a receipt for every payment". Do not claim legal compliance, bank-grade security or uptime.
   e. For agents: two sentences: agents can pay on behalf of customers and earn a commission on each payment. CTA "Register as an agent" -> /register?role=agent (only if the register page supports it; otherwise link to /register and list it under Known gaps).
   f. FAQ: 5 questions as accessible <details>/<summary> items, for example: What happens if a payment takes a long time? (money stays held, you can check Payments), Can I be charged twice? (no, duplicates are ignored), What does the fee cost? (shown before you pay), What if a payment fails? (money returned to your wallet), Is this a real payment service? (No: it is a university demo project).
   g. Footer: "PayLink is a university demo project. No real money moves." plus links to Log in and Register. Year in the footer comes from code.
3. Behaviour: if the user is already logged in, "/" redirects to /wallet (use the auth context). Smooth scroll for anchors only if prefers-reduced-motion is not set. The page is lazy-loaded as its own route chunk.
4. Copy: all text lives in src/i18n/landing.en.ts. Tone: plain, friendly, short sentences, no hype words ("revolutionary", "seamless", "bank-grade"). Do not use real brand names (Fawry, Vodafone Cash, etc.).
5. Meta: <title>, meta description, lang="en", theme-color for light and dark, a simple inline SVG favicon. No analytics, no cookies, no tracking, no external fonts or images.

DESIGN (same tokens, minimal Notion-like)

- Reuse src/styles/tokens.css only; add landing.css with layout rules (no new colors).
- Flat blocks, 1px borders, 4 to 6px radius, no gradients or shadows, no stock illustrations.
- Headline about 40px on desktop (about 30px on mobile), body 15 to 16px, muted secondary text.
- Light and dark must both look right. Layout must work at 360px; use logical CSS properties.

QUALITY

- Exactly one h1; sections use h2 with ids matching the nav anchors; landmarks (header, main, footer, nav) with labels; visible focus; contrast at least 4.5:1; the preview card is aria-hidden; the mobile menu traps no focus and closes on Escape and on link click.
- Page weight: the landing chunk should add under about 20 KB gzipped; no new dependencies.
- Reuse existing Button, Tag and Layout pieces where they fit; do not duplicate components.

TESTS

- renders one h1, the four sections and the footer note;
- "Get started" links to /register and "Log in" to /login;
- an authenticated user visiting "/" is redirected to /wallet;
- the mobile menu opens, is keyboard operable, closes on Escape;
- FAQ items toggle with the keyboard;
- a test that fails if the strings "Fawry" or "Vodafone" appear in the landing copy.

DEFINITION OF DONE
[ ] pnpm --filter @paylink/web lint, test and build pass
[ ] Landing is a separate lazy chunk; report its gzipped size
[ ] No images, external fonts or new dependencies (list package.json changes: expected none)
[ ] Grep for hex colors outside tokens.css finds none
[ ] Page is usable at 360px and in dark mode (describe how you checked)
[ ] docs/prompt-log.md updated as specified in PROMPT LOGGING, with the Verdict left as pending for a human

FINAL REPORT
Summary (5 lines), files added, how to view it (route and command), definition-of-done table, assumptions, known gaps, the prompt-log rows you added.
