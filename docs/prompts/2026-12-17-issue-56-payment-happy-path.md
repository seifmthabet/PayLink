# Issue #56 — ElectroCo payment happy path

- Date: 2026-12-17
- Stage: Phase 2 — Payment creation happy path
- Tool/model: T3 Code / OpenCode (DeepSeek V4.1 Flash Free)

## Prompt

Implement the approved Issue #56 successful ElectroCo payment happy path:
customer-initiated payment creation from `INITIATED` through wallet hold,
post-commit biller `pay` call, capture, `COMPLETED`, ledger/audit/outbox
consistency, and real-PostgreSQL integration coverage.

Requirements and constraints:

- Use required `billerCode`, `serviceCode` and `customerInputs`; allow optional
  `inquiryId` as correlation only. The payment path revalidates catalog inputs,
  re-inquires the biller, recalculates fees, enforces min/max, and never trusts
  client amounts.
- Idempotency hash covers only `billerCode`, `serviceCode` and canonicalized
  `customerInputs`; `inquiryId` never changes the payment intent.
- Scope to customer-initiated payments only; exclude agent payments,
  commission payout, failures, timeouts, retries, callbacks, reconciliation
  and refunds. Non-`PAID` results must not capture or complete.
- Customer payment commission is `0.00`; omit `commission` from the response
  and return `billerReference` immediately.
- Add nullable `service_id` with a cross-schema FK to
  `catalog.biller_services(id)`. Keep `billAccountRef` null and do not persist
  raw meter/account inputs.
- Reuse existing payment, hold/capture, biller outcome, audit, idempotency and
  outbox mechanisms; do not create a second settlement path.
- Preserve immutable-ledger and atomic transaction invariants; no
  floating-point money assertions.
- Follow the approved plan in `docs/plans/issue-56-implementation-plan.md`,
  make every implementation step a separate commit, write failing real-PostgreSQL
  integration coverage first, add Mermaid diagrams/ADRs and update
  `docs/prompt-log.md`, then open a PR.

## Decisions approved during planning

1. Fresh-quote payment contract instead of `{ inquiryId }`.
2. `inquiryId` is correlation only and is excluded from the idempotency hash.
3. Customer commission is `0.00`; platform receives the full fee; response
   omits `commission`.
4. New `PaymentOrchestrationModule` composes public ports to avoid the
   existing `PaymentsModule` ↔ `BillerIntegrationModule` cycle.
5. Creation, hold, history and `SENT_TO_BILLER` commit in one transaction
   before invoking the biller adapter; completion remains exclusively through
   `BillerOutcomeHandler`.
6. `holdFunds` accepts an outer transaction while preserving standalone
   behavior and replay idempotency.
7. Main integration test uses real PostgreSQL, real Drizzle transactions and
   repositories, production wiring, the real ElectroCo adapter, and the actual
   in-process ElectroCo mock, with independent observer and `FOR UPDATE NOWAIT`
   lock probes during a deterministic biller pause.
8. Non-`PAID` outcomes are explicitly unsupported in this slice; no capture or
   `COMPLETED`, and no hidden feature flag.
