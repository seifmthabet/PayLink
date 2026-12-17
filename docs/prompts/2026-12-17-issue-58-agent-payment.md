# Issue #58 — Agent pays on behalf of a customer

- Date: 2026-12-17
- Stage: Phase 2 — Agent payment on behalf of a customer (FR-17)
- Tool/model: T3 Code / OpenCode (DeepSeek V4.1 Flash Free) -> Antigravity (Gemini 4 Hydrogen)

## Prompt

Prepare a detailed implementation plan for GitHub Issue #58 — Agent pays on
behalf of a customer:

- Authenticate an active agent initiating a bill payment on behalf of a
  customer via `POST /v1/agent/payments`.
- Investigate the repository and decisions log before proposing changes; report
  missing/ambiguous decisions rather than guessing.
- Distinguish agent, customer, paying account, and commission beneficiary.
- Apply payment limits (`singlePaymentLimit` and `dailyLimit`) to the actual
  paying account.
- Reuse existing payment orchestration, wallet hold/capture,
  `BillerOutcomeHandler`, idempotency, outbox, and audit conventions.
- Post agent commission only on `COMPLETED`, idempotently, and never on init,
  hold, pending, `UNKNOWN`, failed, or rejected payments.

## Decisions confirmed & implementation instructions

1. Paying wallet: authenticated agent's wallet funds the payment.
2. Agent–customer scope: pre-associated customers only.
3. Commission beneficiary: authenticated agent's `AGENT` wallet, with missing
   or non-`AGENT` wallet rejected pre-hold.
4. Limits scope: enforce both `singlePaymentLimit` and `dailyLimit` on the
   paying account.
5. Safe projections: agent payment responses and errors omit `customerId` and
   customer PII.

Implementation follow-up: go ahead with the plan, do every step in a separate
commit, add diagrams in `docs/design/` and an ADR in `docs/adr/`, update
`docs/prompt-log.md` with session prompts, and open a PR when finished.
Follow-up continuation prompts: `"continue"`.
