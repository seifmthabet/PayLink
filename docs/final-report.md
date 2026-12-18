# PayLink — Final Project Report

**Course project:** PayLink bill-payment platform  
**Report prepared:** 18 December 2026  
**Status:** Markdown draft for team review and PDF export

> Submission status: this is a Markdown draft, not a page-count-checked PDF. The Compose quick start and cloud comparison are documented, but automatic `main` deployment, full API E2E gating on every push, the prompt-log threshold, and the recorded demo video are not yet evidenced. See sections 8–10.

## Executive summary

1. PayLink is a modular payment platform with a NestJS API, PostgreSQL, RabbitMQ, a web client, and mock billers.
2. The backend implements wallet ledger/holds, biller adapters, fee strategies, idempotent payment processing, payment state transitions, and asynchronous notifications.
3. On 18 December 2026, the API coverage run passed **100 test files / 878 tests**, with **83.95% line coverage** across the configured domain/application scope.
4. Docker Compose provides a reproducible local stack; notification delivery is isolated in a separate worker.
5. The required 100 payment/second load target, persistent main-branch deployment, and several report/demo evidence items are not established by the repository evidence reviewed.

## 1. Problem and system overview

PayLink lets customers fund a wallet and pay bills through multiple providers. The central engineering risks are duplicate charges, concurrent spending, provider-specific protocol changes, ambiguous timeouts, failed payment reversals, and notification-provider outages.

The implementation uses TypeScript, NestJS, Drizzle ORM, PostgreSQL, RabbitMQ, and Docker Compose. The API is organized as a hexagonal modular monolith: feature modules own their domain/application behavior and communicate through ports. Biller-specific wire protocols live in the biller-integration module. An outbox publishes payment events, and the notifications worker handles asynchronous delivery and retries.

The Compose stack includes the API, web app, notifications worker, database, broker, migration/seed jobs, and mock billers. The [README](../README.md) documents the one-command demo start and seeded accounts.

## 2. Functional scope and architecture

The backend covers customer/account flows, wallet balances and transaction history, ledger entries, card and agent top-ups, biller catalog and inquiry, fee calculation, payment creation and lifecycle enforcement, idempotency, holds/capture/release, timeout-to-unknown and later resolution, callbacks, support lookup/blocking, audit, reconciliation, and notifications.

Four mock biller integrations are registered: ElectroCo, AquaCo, TopUpNet, and NetCo. The required three differ in protocol and outcome behavior. Generated [OpenAPI documentation](./openapi.json) contains 39 operations across 38 paths, exceeding the brief's minimum of 20 documented endpoints.

Architecture decisions are recorded in [26 accepted ADRs](./adr/README.md), including dedicated records for architecture style, module communication, and data ownership. Notifications use a separate worker and RabbitMQ retry queues. Reconciliation publishes jobs through RabbitMQ while its domain and persistence remain in the API.

## 3. Hard-case test evidence

The repository contains tests corresponding to all eight scenarios in the brief:

| Hard case | Test evidence |
|---|---|
| Duplicate payment request | [idempotency-store E2E](../apps/api/test/idempotency-store.e2e-spec.ts) and payment creation tests |
| ElectroCo timeout becomes `UNKNOWN`; hold remains | [payment-timeout E2E](../apps/api/test/payment-timeout.e2e-spec.ts) |
| AquaCo refusal releases the hold and records a safe failure | [AquaCo refusal E2E](../apps/api/test/aquaco-refusal.e2e-spec.ts) |
| Concurrent payments cannot overdraw one wallet | [payment concurrency E2E](../apps/api/test/payment-concurrency.e2e-spec.ts) |
| SMS failures are retried without changing payment state | [notifications worker E2E tests](../apps/notifications-worker/test/notifications-worker.e2e-spec.ts) |
| Duplicate TopUpNet callback is ignored | [TopUpNet callback E2E](../apps/api/test/topupnet-callback.e2e-spec.ts) |
| Settlement mismatch is reported | [reconciliation report E2E](../apps/api/test/reconciliation-report.persistence.e2e-spec.ts) |
| New biller is isolated to integration/configuration | [new-biller extension E2E](../apps/api/test/new-biller-extension.e2e-spec.ts) |

The tests exist, but the CI workflow does not run the API E2E configuration. Therefore CI does not currently satisfy “runs all tests” on every push. Run and record the full hard-case suite on the final commit and add that suite to CI before claiming this criterion is met.

## 4. Tests and measured results

**API domain/application coverage run (18 December 2026; recorded result, not independently rerun during this documentation update):**

```text
Command: pnpm --filter api build:deps && pnpm --filter api test:cov
Test files: 100 passed
Tests: 878 passed
Statements: 83.97%
Branches: 77.10%
Functions: 86.02%
Lines: 83.95%
```

Coverage includes the configured domain and application source scope. All four reported percentages exceed the 70% threshold. This command runs `*.spec.ts`; it is not evidence that the full E2E suite passed.

The repository's recorded k6 read-heavy run used 8 virtual users for 8 seconds and reported 2,511 requests, zero failed requests, all checks passing, and p95 latency of 11.96 ms. It exercises read endpoints, not bill-payment writes. The brief's target of 100 payments/second for one minute (approximately 6,000 payments) remains **unverified**.

## 5. Design patterns

| Pattern | Application in PayLink | Main code |
|---|---|---|
| Adapter | Provider-specific REST/XML/callback behavior is mapped to a canonical biller contract. | `apps/api/src/modules/biller-integration/infrastructure/` |
| Factory | Validates and selects a biller adapter by code. | [BillerAdapterFactory](../apps/api/src/modules/biller-integration/application/biller-adapter.factory.ts) |
| Strategy | Fixed, percentage, and tiered fees share one calculation interface. | `apps/api/src/modules/fees/domain/` |
| State transition table | Payment transitions are allowed only by the lifecycle table. | [payment-transition-table.ts](../apps/api/src/modules/payments/domain/payment-transition-table.ts) |
| Observer / publish-subscribe | Payment events are consumed asynchronously by a separate notification worker. | [notifications worker](../apps/notifications-worker/) |

The full catalogue, including problem statements, prompts, answer summaries, critique, and code references, is in [design-pattern-catalogue.md](./design-pattern-catalogue.md). Its prompts and “before” snippets are explicitly retrospective; replace them with archived original refactoring artifacts if required for historical evidence.

## 6. Architecture quality analysis

The design favors transactional correctness and change isolation over independent deployment of every module. The modular monolith keeps payment, wallet, and ledger operations close to the PostgreSQL transaction boundary. RabbitMQ and the outbox handle asynchronous work; the notifications worker can be deployed/scaled separately.

- **Performance:** read latency is promising in the recorded smoke test, but required payment-write throughput has not been measured.
- **Availability:** outbox, retry queues, worker health checks, and `UNKNOWN` payment handling protect against transient broker, notification, and biller outcomes. The local deployment remains single-host and has no demonstrated high-availability failover.
- **Modifiability:** explicit ports, adapter contracts, module boundaries, 26 ADRs, and the isolated ElectroCo v2 change make changes more contained. These boundaries add interfaces and contract-test maintenance.

The [one-page architecture quality analysis](./architecture-quality-analysis.md) gives the attribute assessment and alternatives in more detail.

## 7. ElectroCo v2 change

The v2 change preserves PayLink's canonical adapter contract while keeping request signing, provider field mapping, piaster conversion, and response mapping in the ElectroCo integration. Commit `5d0fd74` changes exactly these seven files:

1. `.env.example`
2. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v1.adapter.ts`
3. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.ts`
4. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.adapter-helpers.ts`
5. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.ts`
6. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco-v2.adapter.spec.ts`
7. `apps/api/src/modules/biller-integration/infrastructure/electroco/electroco.config.spec.ts`

No payment, wallet, fee, account, or reconciliation source file changed in that v2 commit. See the [full change report](./electroco-v2-change-report.md).

## 8. CI and deployment

The [CI workflow](../.github/workflows/ci.yml) runs on every push and pull request. It runs lint, API unit tests with coverage artifact upload, notifications-worker unit tests, type checks, OpenAPI checks, workspace build, and API/worker image builds. It does not run the API E2E suite, so the “all tests” criterion is unmet. CI also does not deploy the full stack.

The [deployment script](../scripts/deploy.sh) builds images, starts the Compose stack, checks API health including database and RabbitMQ, and can roll back to the previous image tag. The [deploy workflow](../.github/workflows/deploy.yml) is manually triggered and stores deployment state under the GitHub runner's temporary directory. That runner is ephemeral; it does not deploy on `main` to a persistent self-hosted runner or team laptop. Health checking and rollback exist in the script, but automatic local deployment from `main` is unmet. The README gives a two-command local start: `pnpm install --frozen-lockfile`, then `./scripts/demo-up.sh`.

The existing local Compose deployment is appropriate for the class demo. A VM and a managed-container alternative are compared in [deployment-comparison.md](./deployment-comparison.md). The cloud comparison is illustrative and must be recalculated for the team's chosen region, sizes, and managed database/broker services.

## 9. Use of AI and lessons learned

The current `docs/prompt-log.md` contains 100 dated entries, 59 labeled Phase 2, and 3 Phase 2 entries marked `Fixed`; none is explicitly marked `Rejected`, and 3 Phase 2 entries remain pending. These are mechanical label counts, not proof that corrections are distinct AI suggestions with human reasons, nor that five entries are new relative to the course's starting point. The requirement for at least five new entries, including at least five suggestions rejected or fixed with reasons, is therefore **not established**. Add genuine dated session entries and record each specific suggestion and why it was rejected or corrected; do not invent retrospective interactions.

AI was used for planning, code generation, test writing, documentation, and troubleshooting. The useful pattern was to give it bounded tasks, require tests and repository conventions, then verify the result through type-checking, unit/integration tests, and CI. AI output was not treated as authoritative: protocol boundaries, money precision, state transitions, retry behavior, and deployment claims require human review. See [prompt-log.md](./prompt-log.md) and add a real fifth correction entry with the actual prompt and reason before final export.

The prompt log names Saif Mohammed, Kareem Essam, and Yousef Ahmed as contributors. Confirm the team's role allocation from the actual contribution history; this report does not infer leadership roles from prompt-log authorship.
