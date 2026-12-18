# Architecture decision records

This index tracks accepted architecture decisions. Each ADR records its
context, decision, and consequences; check the implementation and current
package README files alongside an ADR when verifying behavior.

| ADR | Title | Status |
|---|---|---|
| [0001](./0001-money-rounding.md) | Money precision and rounding | Accepted |
| [0002](./0002-payment-lifecycle.md) | Payment lifecycle and transition table | Accepted |
| [0003](./0003-idempotency.md) | Idempotency keys and stored responses | Accepted |
| [0004](./0004-transactional-outbox.md) | Transactional outbox for domain events | Accepted |
| [0005](./0005-separate-accounts-schema.md) | Separate accounts schema and account-owned tables | Accepted |
| [0006](./0006-shared-audit-log.md) | Shared append-only audit log and AuditPort | Accepted |
| [0007](./0007-temporary-limits-config.md) | Temporary typed-config limits until the settings module | Accepted |
| [0008](./0008-wallet-holds-and-locking.md) | Wallet holds, ledger buckets and row locking | Accepted |
| [0009](./0009-capture-release-and-system-wallets.md) | Capture, release and system wallets | Accepted |
| [0010](./0010-registration-and-login.md) | Registration and login with the auth library | Accepted |
| [0011](./0011-wallet-primitives-and-payment-orchestrator.md) | Wallet primitives first, payment lifecycle in the orchestrator | Accepted |
| [0012](./0012-split-accounts-and-wallets-modules.md) | Split accounts and wallets into separate modules | Accepted |
| [0013](./0013-biller-outcome-handler.md) | Biller outcome handler and minimal payment persistence | Accepted |
| [0014](./0014-payment-reference-lookup.md) | Payment lookup by reference with complete history | Accepted |
| [0015](./0015-idempotent-rabbitmq-consumers.md) | Idempotent RabbitMQ consumers and dead-letter handling | Accepted |
| [0016](./0016-notifications-infrastructure.md) | Notifications infrastructure, channel ports, templates, and persistence | Accepted |
| [0017](./0017-biller-integration-owns-provider-protocols.md) | Biller integration owns all provider protocols and credentials | Accepted |
| [0018](./0018-bill-inquiry.md) | Stateless bill inquiry with fee quoting and guarded provider calls | Accepted |
| [0019](./0019-payment-creation-happy-path.md) | Fresh-quote customer payment creation and the happy path | Accepted |
| [0020](./0020-payment-timeout-unknown-and-provisional-idempotency.md) | Payment timeout as UNKNOWN with held funds and provisional idempotency | Accepted |
| [0021](./0021-agent-payment-on-behalf-of-customer.md) | Agent pays on behalf of a customer | Accepted |
| [0022](./0022-safe-biller-refusal-refunded-outcome.md) | Safe biller refusal mapping and atomic REFUNDED outcome | Accepted |
| [0023](./0023-notifications-worker-extraction-and-retries.md) | Dedicated notifications-worker, wait-queue retries, error classification, and idempotency | Accepted |
| [0024](./0024-hexagonal-modular-monolith.md) | Hexagonal modular monolith for the PayLink API | Accepted |
| [0025](./0025-module-communication.md) | Module communication through public ports and asynchronous messaging | Accepted |
| [0026](./0026-module-data-ownership.md) | Feature modules own their data and persistence adapters | Accepted |
