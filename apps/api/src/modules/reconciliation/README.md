# Settlement ingestion

The reconciliation module polls each biller's settlement endpoint for the
previous business date in `TZ_BUSINESS` (default `Africa/Cairo`). ElectroCo,
AquaCo, TopUpNet, and NetCo use separate CSV adapters; ElectroCo also accepts
its v2 piasters amount column. Valid files and normalized rows are written
atomically to `reconciliation.settlement_files` and
`reconciliation.reconciliation_items`. Repeated identical files are
idempotent, and a failed biller fetch does not prevent other billers from being
processed.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ELECTROCO_BASE_URL` | `http://localhost:4001` | ElectroCo settlement source |
| `AQUACO_BASE_URL` | `http://localhost:4002` | AquaCo settlement source |
| `TOPUPNET_BASE_URL` | `http://localhost:4003` | TopUpNet settlement source |
| `NETCO_BASE_URL` | `http://localhost:4004` | NetCo settlement source |
| `SETTLEMENT_INGESTION_POLL_INTERVAL_MS` | `60000` | Retry and polling interval (1,000–3,600,000 ms) |
| `SETTLEMENT_INGESTION_TIMEOUT_MS` | `10000` | Per-source HTTP timeout (1–120,000 ms) |
| `TZ_BUSINESS` | `Africa/Cairo` | IANA timezone used to determine the previous business date |

The worker starts polling after application bootstrap. Configure the base URLs
to the biller hosts reachable from the API process; Docker Compose uses the
`mock-billers` service for all four sources.

## Read-only reconciliation report

Support can request `GET /v1/support/reconciliation/reports/{businessDate}`
with an ISO calendar date. The report compares each ingested settlement file
with payments for that biller and date. It reports matches, status and amount
mismatches, payments missing at the biller, settlement rows missing in PayLink,
and flags locally `FAILED` payments that are listed for support review. `PAID`
maps to `COMPLETED`; `REFUSED` maps to `FAILED` or `REFUNDED`.

The response lists billers whose settlement files are not yet available.
Payment outcome candidates are selected using `TZ_BUSINESS`, including local
day boundaries across daylight-saving changes. The report only reads stored
files and payment data; it does not change payment state, wallet balances, or
ledger entries and never applies automatic fixes.
