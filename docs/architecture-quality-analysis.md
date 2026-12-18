# Architecture Quality Analysis

**Prepared:** 18 December 2026  
**Decision assessed:** Hexagonal modular monolith for the API, with RabbitMQ and a separate notifications worker.

## Architecture and quality attributes

PayLink groups accounts, wallets, payments, biller integration, catalog, fees,
and reconciliation into NestJS feature modules. Modules expose public ports;
PostgreSQL owns financial state. Payment outcomes and events commit through
transactional boundaries, then RabbitMQ carries asynchronous notifications and
reconciliation jobs. Notifications run in a separate NestJS worker. Docker
Compose starts the API, worker, database, broker, web client, and mock billers.

| Attribute | Assessment |
| --- | --- |
| **Performance** | A recorded read-heavy k6 smoke run (8 virtual users, 8 seconds) completed 502 iterations and 2,511 requests with no failures; p95 was 11.96 ms. It exercises health, catalog, payment-list, wallet, and history reads. It does not measure payment writes or prove the brief's target of 100 payments/second for one minute (about 6,000 payments). That target remains unverified. |
| **Availability** | The outbox retains events across broker outages; notification retries and payment `UNKNOWN` handling address transient failures without releasing funds prematurely. Compose and its PostgreSQL/RabbitMQ dependencies remain single-host. There is no demonstrated multi-zone failover or measured isolation run for a biller outage. |
| **Modifiability** | The `BillerAdapter` port, factory, provider folders, module ports, and architecture tests contain provider and feature changes. The ElectroCo v2 change stayed in its adapter/configuration area plus tests and `.env.example`. These boundaries improve reviewability but require registrations, interfaces, and contract tests. |

## Options and trade-offs

| Option | Benefit | Cost or risk |
| --- | --- | --- |
| Layered monolith | Few deployment units and straightforward local setup | Informal boundaries can couple features; the API scales as one unit |
| Microservices for all modules | Independent deployment and scaling | More network failure modes, operational work, and distributed consistency concerns |
| **Modular monolith plus notifications worker (chosen)** | Keeps payment and wallet transactions cohesive while isolating slow notification delivery | Requires RabbitMQ, outbox/retry logic, and at-least-once handling |

The chosen approach fits a local database-backed payment system: it keeps
money movement transactional and provider protocols replaceable. Modifiability
has the strongest evidence. Availability is bounded by the single-host setup,
and payment-write performance has not been measured at the required load.
Priorities for further evidence are a sustained payment-write test and an
end-to-end biller-outage isolation run.

**Supporting evidence:** [ADR index](./adr/README.md), [module ownership ADR](./adr/0026-module-data-ownership.md), [notifications worker ADR](./adr/0023-notifications-worker-extraction-and-retries.md), [biller ownership ADR](./adr/0017-biller-integration-owns-provider-protocols.md), and [read-heavy k6 script](../scripts/k6/read-heavy.js).
