# Architecture Quality Analysis

**Prepared:** 18 December 2026  
**Decision assessed:** Hexagonal modular monolith for the API, with asynchronous work through RabbitMQ and a separate notifications worker.

## Architecture

PayLink keeps business capabilities in API modules with explicit ports and adapters. PostgreSQL is the system of record for accounts, wallets, payments, audit, and reconciliation. The API publishes events through the transactional outbox; RabbitMQ carries asynchronous work. Notification delivery runs in a separate NestJS process, while reconciliation work is scheduled/published through the broker and handled by the reconciliation module. Docker Compose starts the API, worker, database, broker, web client, and mock billers.

The approach favors clear internal boundaries without operating a fleet of microservices. The ADR set documents money precision, payment lifecycle, idempotency, outbox behavior, module ownership, and worker extraction; see [the ADR index](./adr/README.md).

## Quality attributes

### Performance — promising read latency; payment throughput not demonstrated

The repository records a k6 read-heavy run with 8 virtual users over 8 seconds: 502 iterations, 2,511 requests, zero failed requests, all checks passing, and p95 latency of 11.96 ms. The scenario exercises health, catalog, payment-list, wallet, and transaction-history reads. It is useful smoke evidence, but it does **not** measure bill-payment writes or prove the brief's target of 100 payments/second for one minute.

Payment correctness uses database transactions, wallet row locking, and idempotency constraints. Those protect concurrent updates, but throughput at the target load still needs a dedicated write-load test and measured result. Do not present the read benchmark as proof of the 6,000-payment requirement.

### Availability — isolation and recovery mechanisms exist; deployment is single-host

The biller adapter boundary keeps provider protocols separate. The transactional outbox prevents a committed payment from losing its event when the broker is temporarily unavailable. The notifications worker has its own health endpoint, bounded retry queues, and terminal delivery states; notification failure does not roll back a completed payment. Payment timeouts become `UNKNOWN`, preserving the hold until a definitive outcome arrives.

The local Compose stack and current deployment design still have single-host failure modes: PostgreSQL and RabbitMQ are required dependencies, and there is no demonstrated multi-zone failover or measured biller-outage isolation run. The deployment workflow uses an ephemeral GitHub-hosted runner, so it is not a persistent availability target.

### Modifiability — strongest attribute

The `BillerAdapter` port, adapter factory, and per-provider folders contain wire-protocol changes. The ElectroCo v2 commit changes seven files limited to `.env.example` and the ElectroCo adapter/configuration area, including its tests. The `new-biller-extension.e2e-spec.ts` test guards the “new integration and configuration only” requirement. Feature modules communicate through ports rather than importing one another's persistence schemas.

This structure makes provider and module changes reviewable, at the cost of more interfaces, registrations, and contract tests than a single-process prototype.

## Alternatives and trade-off

| Option | Benefit | Cost/risk for this project |
|---|---|---|
| Layered modular monolith | Fewer deployment units; easy local setup; clear domain modules | A single API process scales as a unit; boundaries require tests and review |
| Microservices for all modules | Independent deployments and scaling | More network, deployment, observability, and data-consistency work than the team project needs |
| Modular monolith plus worker split (chosen) | Keeps payment transactions cohesive while isolating slow/retryable notification delivery | Requires broker operations, outbox/retry logic, and careful at-least-once handling |

## Assessment

The chosen architecture is a good fit for a local, database-backed payment system: it keeps money movement transactional and makes biller integrations replaceable. Modifiability is supported by code boundaries and tests. Availability has meaningful recovery mechanisms, but the current deployment is not highly available. Performance is promising for reads but **unverified for the required payment-write throughput**. The next evidence to collect is a sustained write-load run plus an end-to-end test proving that one mock biller's outage does not block payments to another.

## Pipeline and local deployment evidence

The push and pull-request workflow (`.github/workflows/ci.yml`) runs lint, API unit tests with coverage artifact upload, notifications-worker unit tests, type checks, OpenAPI checks, workspace build, and API/worker container builds. It does not run the API end-to-end suite, so it does not yet demonstrate that **all** tests pass on every push. The required full test gate remains incomplete.

The local deployment path is Docker Compose, started by `./scripts/demo-up.sh`; `scripts/deploy.sh` also supports a Compose deployment, bounded API/database/RabbitMQ health checking, and rollback to a previous image tag. However, `.github/workflows/deploy.yml` is manual (`workflow_dispatch`), runs on an ephemeral GitHub-hosted runner, and stores release state in that runner's temporary directory. It does not deploy to a persistent team laptop or self-hosted runner on `main`. Thus a health check and rollback mechanism exist in code, but the brief's automatic main-branch local deployment is **not demonstrated** by the current workflow.

Sources: [API gap report](./api-gap-report.md), [notifications worker ADR](./adr/0023-notifications-worker-extraction-and-retries.md), [biller ownership ADR](./adr/0017-biller-integration-owns-provider-protocols.md), and [read-heavy k6 script](../scripts/k6/read-heavy.js).
