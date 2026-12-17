# Issue #57 — ElectroCo timeout to UNKNOWN

- Date: 2026-12-17
- Stage: Phase 2 — Payment timeout and unknown outcome
- Tool/model: T3 Code / OpenCode (DeepSeek V4.1 Flash Free)

## Prompt

Prepare an implementation-ready plan for Issue #57: ElectroCo times out after
10 seconds, the payment becomes `UNKNOWN`, the hold remains intact, and the
API reports processing.

Requirements and constraints:

- Investigate the actual repository behavior before proposing changes.
- Treat the timeout as an uncertain external outcome: never `FAILED`, never
  release/refund/capture, never auto-retry.
- Keep the hold committed before the external call; no database transaction
  open during the biller wait.
- Use the configurable 10,000 ms timeout and the actual 12,000 ms ElectroCo
  mock delay.
- Integration test must use real PostgreSQL, real application orchestration,
  the real ElectroCo adapter and the actual in-process mock; no mocked biller
  port, SQLite substitute, fake transactions or fake timers.
- Preserve the state machine, immutable ledger, audit/history, idempotency and
  outbox conventions; do not invent contracts or events.
- Report verified behavior, assumptions and proposed changes separately.
- Planning only; do not modify source, tests, schema, migrations, config,
  dependencies or existing docs.

## Approval follow-up

1. Approve the dedicated timeout-recording method on `BillerOutcomeHandler`.
2. Approve `202 Accepted` with `status: "UNKNOWN"` and
   `billerReference: null`, including the corresponding OpenAPI nullability
   correction.
3. Confirm scheduled 1/5/15-minute re-query is outside #57.
4. Reuse `payment.outcome.applied` for timeout audit; no new event or action.
5. Address idempotency-key release after a post-timeout persistence
   failure/crash.

Implementation instructions: go ahead with the plan, make every step a
separate commit, add diagrams in docs and an ADR, update the prompt log with
the session prompts, and open a PR when finished.
