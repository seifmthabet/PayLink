# Issue #55 — Bill inquiry endpoint (amount, fee, total)

- Date: 2026-12-16
- Stage: Phase 2 — Bill inquiry (FR-8, P2-22)
- Tool/model: T3 Code / OpenCode (DeepSeek V4.1 Flash Free)

## Prompt

Implement PayLink Issue #55 (`[P2-22] Bill inquiry endpoint (amount, fee,
total)`, FR-8): add an authenticated endpoint that returns the bill amount,
calculated service fee and total payable amount before payment.

Plan the work first, then implement each step in its own commit, with failing
tests written first for the feature where required by the issue definition of
done. Reuse the Biller Catalog, Biller Integration adapter abstraction, Fees /
Commissions calculator and shared `Money`. Validate all required fields before
any external call; resolve adapters only through the catalog/integration
architecture; never expose raw biller responses; never use JavaScript
floating-point arithmetic for money.

The inquiry must be stateless: it must not create payments, change payment
state, hold or reserve wallet funds, modify balances, write ledger entries,
emit payment events or dispatch bill-payment work.

Fee rules: electricity fixed 2.50 EGP, water fixed 2.50 EGP, mobile 1.5% with
minimum 1 EGP, internet tiered 2/4 EGP, active promotion 0 EGP.

Open the PR when complete, add Mermaid diagrams and ADRs to docs, and update
`docs/prompt-log.md` with the session prompts.

## Decisions approved during planning

1. Use `serviceCode` in the request/contract (not `serviceId`).
2. Keep inquiry stateless; no persisted quote.
3. Return `422` for unsupported inquiry.
4. Return `404` when the biller reports no bill.
5. Do not enforce catalog min/max on the inquiry bill amount; enforce them in
   payment later.
6. Use one "unknown or unavailable" wording for disabled vs unknown
   biller/service.
7. Associate only the agent/customer actor; inquiry has no customer context.
8. Encrypt/safeguard sensitive data and keep quote TTL within 30 seconds.
9. Add rate limiting to prevent server overload.
10. Extend error/logging behavior for observability and audit logs.
11. Omit `customerName` and `dueDate` from the response.

## Follow-ups applied

- Add stable service codes and code-based lookup/validation to the Biller
  Catalog without breaking existing `serviceId` behavior.
- Use `POST /v1/payments/inquiries` with a strict body
  (`billerCode`, `serviceCode`, `customerInputs`), `@Roles(Customer, Agent)`
  and `200` success responses.
- Add per-actor in-memory rate limiting with `RATE_LIMITED` → HTTP `429`.
- Add unit tests first, then implementation, API wiring/OpenAPI, PostgreSQL
  e2e coverage, ADR 0018, sequence/decision diagrams, and this log entry.
