# 0024. Hexagonal modular monolith for the PayLink API

- Status: Accepted (documents the current architecture baseline)
- Date: 2026-12-18

## Context

PayLink has payment, wallet, biller, account, and reconciliation capabilities
that need clear ownership and safe money transactions. The team needs a design
that supports provider changes and tests without requiring a large distributed
deployment to run the course project. Notifications have different scaling and
failure needs and already run in a separate worker.

## Options considered

| Option | Benefits | Costs and risks |
| --- | --- | --- |
| Layered monolith with shared persistence conventions | One API deployment and a simple local runtime | Boundaries are informal; modules can become coupled through shared services and tables |
| Hexagonal modular monolith (chosen for the API) | Explicit ports/adapters and feature ownership keep domain rules testable while payments and wallets share a transaction boundary | Requires public module APIs, boundary tests, and care to prevent internal imports |
| Microservices for every capability | Independent deployment and scaling for each domain | Adds network failure modes, distributed transactions, service operations, and local setup work disproportionate to this workload |

## Decision

Keep payment, wallet, account, catalog, fee, and reconciliation capabilities in
the NestJS API as feature modules. Each module exposes its supported ports and
module class through its public `index.ts`; domain and application code remain
independent of persistence and transport details. Keep Notifications as a
separate process because its delivery retries and provider failures must not
affect payment state. Use PostgreSQL for financial transactions and RabbitMQ
for asynchronous events and jobs, with the transactional outbox for events
that must agree with committed state.

## Consequences

- Payment creation, wallet holds, ledger postings, audit, and outcome records
  can share a PostgreSQL transaction.
- Modules can be tested and changed behind ports, but the API still deploys as
  one unit and scales as one unit.
- The notifications worker can scale independently; RabbitMQ, the outbox, and
  at-least-once consumer behavior add operational and implementation cost.
- Compose remains a practical local deployment for the complete system.

## Related decisions

- [0004 — Transactional outbox](./0004-transactional-outbox.md)
- [0012 — Accounts and wallets module split](./0012-split-accounts-and-wallets-modules.md)
- [0023 — Notifications worker extraction](./0023-notifications-worker-extraction-and-retries.md)
