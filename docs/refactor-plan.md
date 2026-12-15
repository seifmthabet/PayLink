# PayLink API — refactor, bug-fix and hardening plan

Status: **proposed**, nothing implemented yet.
Scope: `apps/api`, `packages/contracts` build, API docs and architecture tests.
Rule: **no new product features in this pass.** The goal is to make the
existing surface correct, consistent and cheap to extend before adding the
payment-creation flow and the remaining requirements.

Related review: [api-modules-report.md](./api-modules-report.md).
Gap reports: [api-gap-report.md](./api-gap-report.md) (API vs OpenAPI 1.1.0)
and [web-gap-report.md](./web-gap-report.md) (web vs OpenAPI 1.1.0).

---

## 0. Guardrails

1. **Freeze features.** No new endpoints, no new business flows, no new tables
   unless a bug fix explicitly requires one.
2. **Preserve the money path.** Every biller outcome keeps going through
   `BillerOutcomeHandler`; no second settlement path.
3. **Preserve the public HTTP contract** except for the two documented fixes in
   W4 (callback status semantics, callback timestamp policy).
4. **Small PRs.** One workstream per PR; each PR ends green on the gates in §7.
5. **No big-bang module rewrite.** Move one provider protocol at a time and keep
   the tests as the proof.
6. **Keep env var names stable** so `docker-compose` and the mock billers keep
   working.

---

## 1. Verified baseline (2026-12-14)

| Check | Result | Notes |
| --- | --- | --- |
| `pnpm install` | ok | |
| `pnpm --filter @repo/contracts build` | ok | needed before API lint/test |
| `pnpm --filter api lint` | **pass, 0 warnings** *after* contracts build | before it: 6 bogus type warnings |
| `pnpm --filter api test` | **74 files, 659 passed, 13 skipped** *after* contracts build | before it: **12 suites fail** with `Failed to resolve entry for package "@repo/contracts"` |
| `tsc -p tsconfig.build.json --noEmit` | **pass** | |
| `pnpm --filter api build` | not yet a CI gate | `nest build` is the only type check today |
| e2e (`vitest.config.e2e.ts`) | `test/app.e2e-spec.ts`: **4 passed in 21 s** | Docker + Testcontainers work; the full suite was not completed in this session and is a per-PR gate |

The 12 failing suites on a fresh checkout are a **tooling bug**, not a code
bug: `pretest` builds `@repo/shared-kernel` but not `@repo/contracts`. CI works
around it, local runs do not.

### OpenAPI drift (biggest documentation defect)

`docs/openapi.yaml` is hand-written and has drifted both ways.

| Documented, **not implemented** | Implemented, **not documented** |
| --- | --- |
| `POST /v1/payments/inquiries` | `POST /v1/admin/input-fields` |
| `POST /v1/payments` | `PATCH /v1/admin/input-fields/{id}` |
| `GET /v1/agent/payments` | |
| `POST /v1/payments/{reference}/refund-requests` | |
| `POST /v1/support/refund-requests/{id}/approve` | |
| `PUT /v1/admin/settings/{key}` | |
| `POST /v1/support/users/{id}/block` | |
| `POST /v1/support/users/{id}/unblock` | |
| `GET /v1/notifications` | |
| `POST /v1/admin/reconciliation/run` | |
| `GET /v1/support/reconciliation/items` | |
| `GET /v1/support/reconciliation/items/{id}` | |
| `GET /v1/admin/audit-log` | |
| `GET /v1/admin/reports/daily-totals` | |

This is a contract bug: clients reading the spec will call routes that 404,
while real admin routes are invisible.

### Confirmed functional gaps that are **features**, not bugs

These are deliberately **out of scope** for this pass (see §6):

- no create-payment endpoint or orchestrator;
- no caller of `BILLER_ADAPTER_FACTORY` (so `pay()` is test-only);
- no caller of `WalletHoldPort.holdFunds` (holds exist but are never created by
  a payment);
- no caller of `FRAUD_PAYMENT_ELIGIBILITY_PORT` / `FRAUD_ACCOUNT_LIMIT_PORT`;
- no `SENT_TO_BILLER → UNKNOWN` transition (`BILLER_TIMEOUT` is never emitted);
- no re-query scheduler for `UNKNOWN`;
- reconciliation ingests settlement files but never applies outcomes;
- notifications has no consumer;
- no refund, admin settings, audit-log, reporting, block/unblock endpoints.

Do not "fix" these by adding code in this pass. Remove or mark them in the docs
instead.

---

## 2. Defect list (what this pass actually fixes)

| ID | Severity | Defect | Fix |
| --- | --- | --- | --- |
| B-01 | P0 | Fresh checkout: `api test` fails because `@repo/contracts` is not built | build contracts in `pretest`, `pretest:e2e`, `prelint` |
| B-02 | P0 | Root `pnpm check-types` never type-checks `apps/api` (no script) | add `check-types` + CI step |
| B-03 | P0 | OpenAPI documents 14 non-existent routes and hides 2 real ones | generate the spec from code; move planned routes out |
| B-04 | P1 | TopUpNet callback returns HTTP 200 `accepted: true` even when the outcome was **rejected** (`SETTLEMENT_CONFLICT`, `VERSION_CONFLICT`, `ILLEGAL_TRANSITION`) | map dispositions to status codes; return `applied`/`reason` |
| B-05 | P1 | TopUpNet callback lives in `payments` (N-05 violation) | move protocol half to `biller-integration` (W1) |
| B-06 | P1 | Settlement CSV protocol + biller URLs live in `reconciliation` (same N-05 violation) | move behind a biller-integration settlement source (W2) |
| B-07 | P2 | `payments.biller_callback_events` is generic but never named/documented as the boundary for inbound callbacks | document in ADR; keep |
| B-08 | P2 | `payments` declares its own `NotificationView`/`NotificationStatus` instead of the notifications module's public contract | import the notifications types or drop the unused fields |
| B-09 | P2 | Callback `timestamp` is validated as ISO but never checked for freshness | decide + document replay policy (dedup already prevents double effect) |
| B-10 | P2 | `idempotency_keys` is created in `public`, not a module schema, contrary to the one-schema-per-module rule | document exception **or** add migration to `payments` |
| B-11 | P2 | Agent cash top-up trusts a client-supplied `customerId` and only checks that a wallet exists | add an accounts lookup port or document the accepted risk |
| B-12 | P3 | `apps/api/README.md` is still the Nest starter README | rewrite as the API overview |
| B-13 | P3 | 2 lint warnings in `test/outbox.e2e-spec.ts` (`sort` without comparator) and formatting drift in the wallet repository | fix |

---

## 3. Workstreams

### W0 — Tooling baseline (P0, ~0.5 day)

**Goal:** a clean checkout can prove itself without CI-only workarounds.

| Task | Change |
| --- | --- |
| T0.1 | `apps/api/package.json`: `pretest`, `pretest:e2e` and `prelint` run `pnpm --filter @repo/contracts build` **and** `@repo/shared-kernel build`. Prefer one script (`prebuild:deps`) to avoid duplication. |
| T0.2 | Add `"check-types": "tsc --noEmit -p tsconfig.json"` to `apps/api`; add `pnpm check-types` to the CI test job. |
| T0.3 | Fix B-13 lint warnings; run `pnpm --filter api format`. |
| T0.4 | Add a short "baseline" section to `apps/api/README.md` with the real commands (also fixes B-12). |

**Acceptance**

```sh
rm -rf packages/contracts/dist packages/shared-kernel/dist
pnpm install
pnpm --filter api lint      # 0 warnings
pnpm --filter api test      # 74 files, 0 failed
pnpm --filter api check-types
```

PR: **PR-0 "make the baseline reproducible"**.

---

### W1 — Move the TopUpNet callback into `biller-integration` (P0, ~1.5 days)

**Goal:** payments stops knowing a concrete biller; protocol verification and
translation live with the provider.

| Task | Change |
| --- | --- |
| T1.1 | Add `biller-integration/application/biller-callback.types.ts`: canonical `BillerCallbackEvent { billerCode, reference, externalReference, status: 'COMPLETED' \| 'FAILED', amount, failureReason?, failureCode? }`. |
| T1.2 | Add `callbackSecret` to `TopUpNetConfig` + `topupnet.config.ts` validation; remove `TOPUPNET_CALLBACK_SECRET` reads from `payments` and from `config/env.validation.ts` (keep the env var, move the consumer). |
| T1.3 | Add `biller-integration/infrastructure/topupnet/topupnet-callback.ts`: HMAC-SHA256 over the raw body, `sha256=<hex>` format, Zod schema, mapping to `BillerCallbackEvent`. |
| T1.4 | Move the controller to `biller-integration/api/topupnet-callback.controller.ts`; it verifies, parses and delegates only. `rawBody: true` already exists in `main.ts`. |
| T1.5 | In payments, add `ApplyBillerCallbackService` that is biller-agnostic: resolve payment by reference, match `event.billerCode` to the payment's biller, match amount, call `BillerOutcomeHandler.applyBillerCallback`. |
| T1.6 | Rewire `BillerIntegrationModule` (already imports `PaymentsModule`) and `PaymentsModule`; move/replace the two specs; delete `payments/api/topupnet-callback.*` and `payments/application/topupnet-callback.service.ts`. |
| T1.7 | Update `biller-integration/README.md` and `docs/openapi.yaml` (or the generated spec) with the new ownership. |

**Do not move:** `BillerOutcomeHandler`, `payments.biller_callback_events`, hold
capture/release, audit, outbox, amount validation semantics.

**Acceptance**

- `grep -rn "TOPUPNET" apps/api/src/modules --include=*.ts` returns only
  `biller-integration/**` (and config).
- `pnpm --filter api test` green, including the moved specs.
- `test/payment-outcome.e2e-spec.ts` (concurrent duplicate callback) green.
- New tests: missing signature, malformed signature, malformed body, unknown
  reference, wrong biller, wrong amount, duplicate event.
- No new DB migration.

PR: **PR-1 "move TopUpNet callback to biller integration"**.

---

### W2 — Move settlement sources behind biller integration (P1, ~2 days)

**Goal:** the second N-05 violation disappears; adding a biller's settlement
format stops touching `reconciliation`.

| Task | Change |
| --- | --- |
| T2.1 | Define `SettlementSourcePort` (fetch + parse + normalize to canonical rows) in `biller-integration` (or reuse `SettlementFileAdapter` shape). |
| T2.2 | Move `ElectroCo/AquaCo/TopUpNet/NetCoSettlementAdapter` from `reconciliation/infrastructure/settlement-adapters.ts` into per-biller folders under `biller-integration/infrastructure/<biller>/`. |
| T2.3 | Register them in a `SETTLEMENT_SOURCE_REGISTRY` exported from `biller-integration/index.ts`; reconciliation injects the registry. |
| T2.4 | Reuse each provider's config (`ELECTROCO_BASE_URL`, `AQUACO_BASE_URL`, `TOPUPNET_BASE_URL`, `NETCO_BASE_URL`, timeouts) instead of duplicating them in `settlement-ingestion.config.ts`. Keep env names unchanged. |
| T2.5 | Reconciliation keeps the file store, idempotency hash, scheduling, audit and reconciliation tables. |

**Acceptance**

- `reconciliation` contains no biller names/URLs/CSV headers (except generic
  code).
- Adding a new settlement format requires changes only in
  `biller-integration` + config.
- `test/settlement-ingestion.persistence.e2e-spec.ts` and unit specs green.
- Architecture test from W5 passes.

PR: **PR-2 "move settlement sources to biller integration"**.

---

### W3 — API contract and documentation hardening (P0/P1, ~1 day)

**Goal:** the published contract matches the running app.

| Task | Change |
| --- | --- |
| T3.1 | Add `apps/api` script `openapi:generate` that boots a Nest testing module (no DB calls) or imports `createOpenApiDocument` and writes `docs/openapi.json`. |
| T3.2 | Replace the hand-maintained `docs/openapi.yaml` with the generated artifact, **or** split it: `docs/openapi.yaml` = only implemented routes; `docs/roadmap/openapi.planned.yaml` = future routes. |
| T3.3 | Add the real input-field admin routes; remove/move the 14 phantom routes listed in §1. |
| T3.4 | Document the callback signature header and the 200/409/422/404 semantics from B-04. |
| T3.5 | Add `operationId` coverage and a CI `openapi:check` that fails on drift. |
| T3.6 | Rewrite `apps/api/README.md` as a short real README (module map, commands, docs links). |

**Acceptance**

- Every path in the published spec resolves to a registered controller route.
- `pnpm --filter api openapi:check` is clean.
- Swagger UI (`/docs`) and `/docs-json` still work.

PR: **PR-3 "make OpenAPI truthful"**.

---

### W4 — Correctness fixes (P1, ~1 day)

| Task | Change |
| --- | --- |
| T4.1 (B-04) | Define callback dispositions: `APPLIED` → 200; `DUPLICATE` → 200; `IGNORED/FINAL_STATE` → 200; `REJECTED/SETTLEMENT_CONFLICT` or `VERSION_CONFLICT` → 409 (biller retries); `ILLEGAL_TRANSITION` → 422; unknown reference/biller → 404. Return `{ applied, duplicate, reason }`. |
| T4.2 (B-09) | Decide replay policy: either enforce `|now − timestamp| ≤ N` (configurable, default 24h) or document that dedup is the only protection. Add a test either way. |
| T4.3 (B-08) | Remove `payments`' local notification types; use the notifications module's public types, or delete the always-empty `notifications` field until a consumer exists. |
| T4.4 (B-10) | Either add an ADR note that `idempotency_keys` intentionally lives in `public`, or add a migration to move it to `payments` (only if the table is empty in all environments). Prefer the ADR note in this pass. |
| T4.5 (B-11) | Add an `ACCOUNT_STATUS_PORT` check for agent cash top-up **or** document the accepted risk in the wallet README. Do not wire accounts into wallets (dependency direction); use a port. |
| T4.6 (B-07) | Document `payments.biller_callback_events` as the generic inbound-callback identity boundary in the ADR. |

**Acceptance**

- New controller/service tests for every disposition.
- E2E duplicate-callback test still green.
- No behavior change for `APPLIED`/`DUPLICATE`.

PR: **PR-4 "callback semantics and contract cleanups"**.

---

### W5 — Architecture and regression guards (P1, ~0.5 day)

| Task | Change |
| --- | --- |
| T5.1 | Extend `test/architecture-boundaries.spec.ts` with a provider-token rule. Phase 1: ban `TOPUPNET` outside `biller-integration` + config (locks in W1). Phase 2 (after W2): ban `ELECTROCO`, `AQUACO`, `NETCO` too. |
| T5.2 | Add the inbound callback contract test beside `test/contracts/topupnet-*`. |
| T5.3 | Add the OpenAPI drift test from T3.5. |
| T5.4 | Add a test that every feature module's `index.ts` exports its Nest module (exists) and that no module imports another module's internals (exists) — keep green after the moves. |

**Acceptance:** all architecture tests green in both phases.

PR: **PR-5 "guard the boundaries"**.

---

### W6 — Documentation and ADR (P3, ~0.5 day)

| Task | Change |
| --- | --- |
| T6.1 | New ADR `0017-biller-integration-owns-provider-protocols.md`: outbound adapters, inbound callbacks, settlement sources, config/secret ownership; payments owns outcome application only. |
| T6.2 | Update `apps/api/AGENTS.md`: provider-specific code rule, callback pattern, config ownership. |
| T6.3 | Update `docs/api-modules-report.md` links and the `biller-integration/README.md` route table. |

PR: **PR-6 "document the boundary"** (can fold into PR-5).

---

## 4. Suggested PR sequence and dependencies

```text
PR-0  W0 tooling baseline            (blocks everything; no product change)
  ├─ PR-1 W1 TopUpNet callback       (isolated, P0)
  │    └─ PR-4 W4.1–4.2 callback semantics (depends on PR-1)
  ├─ PR-2 W2 settlement sources      (independent of PR-1 after W0)
  ├─ PR-3 W3 OpenAPI truth           (after PR-1/PR-2 route moves settle)
  └─ PR-5 W5 guards + PR-6 docs      (after PR-1/PR-2)
```

Each PR should be independently deployable and should not change the money
path. Target: **~7 dev-days total**, with PR-0 and PR-1 first.

---

## 5. Per-PR checklist

- [ ] `pnpm --filter api lint` (0 warnings)
- [ ] `pnpm --filter api test`
- [ ] `pnpm --filter api check-types`
- [ ] `pnpm --filter api build`
- [ ] focused e2e suite for the touched behavior
- [ ] `test/architecture-boundaries.spec.ts` green
- [ ] no new `TOPUPNET`/`ELECTROCO`/`AQUACO`/`NETCO` token outside
      `biller-integration` (once W5 lands)
- [ ] docs/spec updated in the same PR
- [ ] no unused export added, no dead file left behind

---

## 6. Explicitly deferred (new features, not part of this pass)

Do **not** start these until W0–W3 are merged:

1. Create-payment endpoint + orchestrator (fraud → fee → hold → send →
   status), wiring `BILLER_ADAPTER_FACTORY`, `IdempotencyService`,
   `FRAUD_PAYMENT_ELIGIBILITY_PORT` and `WalletHoldPort.holdFunds`.
2. `SENT_TO_BILLER → UNKNOWN` on timeout and the 1/5/15-minute re-query
   scheduler (US-21).
3. Reconciliation → `BillerOutcomeHandler` (apply settlement outcomes, close the
   four-source convergence promised by ADR 0013).
4. Refund requests and support approval.
5. Notifications consumer on the outbox + real channel adapters.
6. Admin settings, audit-log, daily totals, block/unblock, reconciliation
   support endpoints (currently only in `docs/openapi.yaml`).
7. Additional per-biller inbound callbacks (ElectroCo/AquaCo) — use the W1
   pattern, do not add branches to payments.
8. Moving `idempotency_keys` into the `payments` schema (only after a data
   check).

---

## 7. Definition of done for the whole pass

- A clean checkout passes lint, unit tests, type check and build with **no
  manual build step**.
- `payments` contains no provider name, provider header, provider signature or
  provider payload.
- `reconciliation` contains no provider CSV format or provider URL.
- The published OpenAPI matches the running app exactly.
- Callback responses distinguish applied / duplicate / rejected outcomes.
- The architecture test fails if a provider token appears outside
  `biller-integration`.
- `docs/api-modules-report.md`, `apps/api/README.md`, `AGENTS.md` and the ADR
  agree with the code.

---

## 8. Risk register

| Risk | Mitigation |
| --- | --- |
| Moving the callback breaks raw-body HMAC | Keep the existing controller spec + mock-billers callback e2e; add one test per failure mode before deleting the old code |
| Config move breaks Compose | Keep every env var name; only change which module reads it; run `docker compose up` smoke test |
| OpenAPI generation needs a DB | Build the document from a testing module with mocked ports, or generate from route metadata; never call real adapters |
| Settlement refactor is bigger than expected | Land W1 first; keep W2 behind the same registry shape and ship provider-by-provider |
| Refactor collides with upcoming feature work | Freeze features; one workstream per PR; no schema changes except the documented exception |
| E2E flakiness hides regressions | Run the focused e2e suite in each PR; keep the full suite as a nightly/manual gate |

---

## 9. First three actions

1. Land **PR-0** (tooling baseline) — it makes every later check trustworthy.
2. Land **PR-1** (TopUpNet callback move) — the smallest high-value boundary fix.
3. Write **ADR 0017** while PR-1 is in review, so the ownership rule is recorded
   before W2 starts.
