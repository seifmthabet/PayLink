# Issue #61 — Payment refusal path: `FAILED` → `REFUNDED` with a clear reason

## Prompt

Implement GitHub Issue #61 following `docs/plans/issue-61-implementation-plan.md`:
route a confirmed customer biller refusal through the normal payment flow so
`SENT_TO_BILLER` reaches `FAILED` then `REFUNDED`, releases the wallet hold
exactly once, persists a safe failure code and reason, returns a clear
customer-facing reason, and exposes the same reason on payment lookup.
Keep callback and re-query refusal paths safe, add a real PostgreSQL + real
AquaCo mock integration test, update OpenAPI, add diagrams and an ADR, update
`docs/prompt-log.md`, commit each step separately, then push and open a PR.

Approved decisions:

1. Atomic `FAILED` + `REFUNDED` in one transaction is acceptable.
2. Use the project OpenAPI `PaymentError` response shape for confirmed refusals.
3. Add `ACCOUNT_SUSPENDED`, preserve a validated raw biller reason code, and add
   the failure-code columns.
4. Map `BILL_ALREADY_PAID` / `BILLER_UNAVAILABLE` to `BILLER_REFUSED` and add
   `failureCode` to `PaymentDetail`.
