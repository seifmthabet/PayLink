# 0025. Module communication through public ports and asynchronous messaging

- Status: Accepted (documents the current communication rules)
- Date: 2026-12-18

## Context

PayLink modules need both immediate answers (such as reading a catalog entry
while creating a payment) and durable background work (such as delivering a
payment notification). A communication rule must protect module boundaries
without making every interaction asynchronous.

## Options considered

| Option | Benefits | Costs and risks |
| --- | --- | --- |
| Direct imports of another module's internals | Fast to implement and easy to trace initially | Couples callers to implementation details and permits bypassing ownership and transaction rules |
| Public ports for in-process calls plus broker events/jobs for asynchronous work (chosen) | Keeps synchronous use cases simple while isolating delayed/retryable work; ports preserve replaceable adapters | Requires public APIs, an outbox for durable events, and idempotent consumers |
| Broker for all module communication | Strong runtime isolation and independent deployment paths | Adds latency and eventual consistency to operations that need immediate results, and complicates local development and error handling |
| Shared database tables as the integration API | Avoids adding transport interfaces | Couples modules to each other's schemas, migrations, and persistence assumptions |

## Decision

Use a feature module's public `index.ts` and exported ports for synchronous
in-process interaction. A module must not import another feature's `api/`,
`application/`, `domain/`, `infrastructure/`, or Drizzle schemas. Use RabbitMQ
for asynchronous events and jobs. Persist payment outcome events in the
transactional outbox within the business transaction, publish them with
publisher confirms, and make consumers safe under at-least-once delivery.
Notifications consume `notification.payment` in their own process. Reconciliation
work is scheduled and consumed through RabbitMQ while its application and data
ownership remain in the API.

## Consequences

- Immediate payment orchestration can call catalog, wallet, and biller ports
  without adding broker round trips to the critical path.
- Notification and reconciliation work can retry independently of the request
  that produced it.
- The API still contains reconciliation's worker and consumer; only notification
  delivery is a separate application process.
- Outbox delivery may be repeated, so consumers must use stable message IDs and
  durable idempotency checks.
- Architecture boundary tests and review are needed to keep imports on public
  module surfaces.

## Related decisions

- [0004 — Transactional outbox](./0004-transactional-outbox.md)
- [0015 — Idempotent RabbitMQ consumers](./0015-idempotent-rabbitmq-consumers.md)
- [0023 — Notifications worker extraction](./0023-notifications-worker-extraction-and-retries.md)
