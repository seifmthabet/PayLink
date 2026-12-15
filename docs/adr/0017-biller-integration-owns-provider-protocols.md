# 0017. Biller integration owns all provider protocols and credentials

- Status: Accepted
- Date: 2026-12-15
- Modules: `apps/api/src/modules/biller-integration`, `apps/api/src/modules/payments`, `apps/api/src/modules/reconciliation`

## Context

Requirement N-05 states that adding or modifying a biller integration must not
require changes outside `biller-integration` and runtime configuration.

After the initial Phase 2 integrations landed, two boundary leaks violated this
rule even though module imports passed `architecture-boundaries.spec.ts`:

1. **Inbound callbacks in `payments`**: `TopUpNetCallbackController`, its Zod
   payload schema, its HMAC-SHA256 header check, `TOPUPNET_CALLBACK_SECRET`
   config reading, and hardcoded `'TOPUPNET'` failure-code mapping lived inside
   `apps/api/src/modules/payments`.
2. **Settlement sources in `reconciliation`**: per-biller CSV adapters and
   provider base URLs lived inside `apps/api/src/modules/reconciliation`.

Because `biller-integration` already imports `payments` (used by
`NetCoBatchWorker` to apply outcomes via `BillerOutcomeHandler`), moving provider
protocols into `biller-integration` introduces no dependency cycle and restores
clean separation between provider wire formats and core financial workflows.

## Decision

`apps/api/src/modules/biller-integration` owns **every provider-specific
protocol, payload format, credential, and endpoint**:

1. **Outbound adapters**: each biller implements `BillerAdapter` under
   `infrastructure/<biller>/` and registers in `BILLER_ADAPTER_CLASSES`, exposed
   to other modules solely via `BILLER_ADAPTER_FACTORY`.
2. **Inbound callbacks**: each provider owns its webhook controller (e.g.,
   `TopUpNetCallbackController` on `POST /v1/callbacks/topupnet`), raw-body
   cryptographic verification, replay-window enforcement, wire schema validation,
   and mapping to a canonical `BillerCallbackEvent` via `BillerCallbackProtocol`.
   Controllers translate `BillerOutcomeHandler` dispositions (`APPLIED`,
   `IGNORED`, `REJECTED`) to HTTP statuses (`200`, `409`, `422`, `404`).
3. **Settlement sources**: each provider exposes a `SettlementSourcePort`
   implementation under `infrastructure/<biller>/` and registers in
   `SETTLEMENT_SOURCE_REGISTRY`, which `reconciliation` consumes without knowing
   provider URLs, CSV headers, or status vocabularies.
4. **Provider configuration & secrets**: all biller URLs, timeouts, callback
   URLs, HMAC secrets, and replay windows live in per-biller config loaders
   inside `biller-integration/infrastructure/<biller>/`.

`payments` and `reconciliation` remain **strictly biller-agnostic**:

- `payments` owns `ApplyBillerCallbackService` (reference lookup, biller-code
  matching via `CatalogQueryPort`, exact `Money` matching),
  `payments.biller_callback_events` (atomic deduplication boundary on
  `(biller_code, external_reference, status)`), and `BillerOutcomeHandler` (the
  single transactional settlement path).
- `reconciliation` owns settlement file scheduling, SHA-256 content
  idempotency, storage in `reconciliation.settlement_files` /
  `reconciliation_items`, and audit logging.

## Consequences

- Adding a new biller or changing a provider protocol touches only
  `biller-integration` (and environment configuration).
- `test/architecture-boundaries.spec.ts` enforces this boundary by forbidding
  provider tokens (`TOPUPNET`, `ELECTROCO`, `AQUACO`, `NETCO`) in any other
  feature module under `src/modules/`.
- `test/contracts/topupnet-callback.contract.spec.ts` verifies the inbound
  HTTP wire contract (HMAC verification, replay window, disposition-to-HTTP
  mapping) at the same evidence standard as outbound adapter contract suites.
