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
