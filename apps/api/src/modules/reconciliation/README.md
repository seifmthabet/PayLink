# Settlement ingestion

The reconciliation module schedules pulls of the previous business date in
`TZ_BUSINESS` (default `Africa/Cairo`), hashes each source file, stores the raw
file and normalized rows atomically, and audits the ingestion. Repeated
identical files are idempotent, and a failed source fetch does not prevent
other sources from being processed.

Provider-specific settlement knowledge (base URLs, endpoint paths, timeouts,
CSV headers and per-biller parsing) lives in the `biller-integration` module.
Reconciliation injects its `SETTLEMENT_SOURCE_REGISTRY` and iterates every
registered `SettlementSourcePort`; adding a biller's settlement format needs
changes only in `biller-integration` and its provider config.

Valid files and normalized rows are written to
`reconciliation.settlement_files` and `reconciliation.reconciliation_items`.
The module owns the file store, idempotency checksum, scheduling, audit and
the reconciliation tables.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SETTLEMENT_INGESTION_POLL_INTERVAL_MS` | `60000` | Retry and polling interval (1,000–3,600,000 ms) |
| `SETTLEMENT_INGESTION_TIMEOUT_MS` | provider timeout | Optional settlement fetch timeout override when a biller's own timeout is unset (1–120,000 ms) |
| `TZ_BUSINESS` | `Africa/Cairo` | IANA timezone used to determine the previous business date |

Provider base URLs and timeouts are the existing per-biller settings read by
`biller-integration`; settlement ingestion does not duplicate them.

The worker starts polling after application bootstrap. Configure the provider
base URLs to hosts reachable from the API process; Docker Compose uses the
`mock-billers` service for all sources.

## Matcher & Difference Report (P2-47, FR-26, Hard Case 7)

`SettlementMatcher` compares ingested settlement rows against PayLink payments
for the business date in `TZ_BUSINESS` (read via `RECONCILIATION_PAYMENT_PORT`)
and classifies every reference into `MATCHED`, `STATUS_MISMATCH`,
`AMOUNT_MISMATCH`, `MISSING_AT_BILLER`, or `MISSING_IN_PAYLINK`. When PayLink
records a payment as `FAILED` or `REFUNDED` while the settlement file lists it as
`PAID`, the difference is flagged for support (`supportFlagged: true`,
`failedButListed: true`). Reconciliation never mutates payments or wallet ledger
entries.

Non-matched differences are stored in `reconciliation.reconciliation_differences`
and exposed to support via:

- `GET /v1/support/reconciliation/reports/:businessDate` (read-only daily difference report)
- `GET /v1/support/reconciliation/items` (paginated differences with status/date/biller/type filters)
- `PATCH /v1/support/reconciliation/items/:id` (mark `reviewed` or `resolved` with notes and audit trail)

## Nightly trigger & reconciliation worker (P2-48)

`ReconciliationNightlyWorker` runs on application startup and checks periodically (every minute). Once the local time in `TZ_BUSINESS` reaches **02:00**, it computes the previous business date and publishes one `reconciliation.run` message through `ReconciliationRunPublisher` and the existing `JobScheduler` (`paylink.jobs` direct exchange, routing key and durable queue `reconciliation.run`, dead-letter queue `reconciliation.run.dlq`). The worker tracks the last requested business date in memory to avoid duplicate requests for the same day.

`ReconciliationRunConsumer` subscribes to `reconciliation.run` as consumer `reconciliation-run` with manual acknowledgement, bounded retries and DLQ routing from the shared RabbitMQ consumer. It calls the same `ReconciliationReportService.reconcileDate(...)` application service with actor `system:reconciliation-nightly` (or the actor in the message) and records `(consumer_name, message_id)` in `messaging.processed_messages` so duplicate deliveries are skipped. The message is acknowledged only after the report and differences are committed. Repeated runs for the same business date remain idempotent through the existing difference upsert. Reconciliation never changes payments or ledger entries.

## Verification

Run reconciliation unit specs with `pnpm --filter api test`. Real
PostgreSQL/RabbitMQ integration specs use the API e2e Vitest configuration and
require Docker:

```sh
cd apps/api
pnpm exec vitest run --config ./vitest.config.e2e.ts test/reconciliation-report.persistence.e2e-spec.ts
```

The admin run endpoint and nightly worker enqueue reconciliation work; neither
path performs automatic payment or ledger corrections.
