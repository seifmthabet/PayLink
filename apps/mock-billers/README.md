# Mock billers

This independent Express service simulates ElectroCo, AquaCo, TopUpNet, and the optional NetCo batch biller. The CLI starts the control API and each biller in a separate Node process, with independent event loops and process memory. They share one file-backed SQLite database and clock; runtime state and request history persist in `DB_PATH`. `createMockBillers()` remains available for in-process contract tests.

## Run

Install workspace dependencies once from the repository root with
`pnpm install --frozen-lockfile`. Then build and start the independent mock
processes from that same root:

```sh
pnpm --filter mock-billers build
pnpm --filter mock-billers start
pnpm --filter mock-billers test
pnpm --filter mock-billers check:isolation
```

Default listeners are ElectroCo `:4001`, AquaCo `:4002`, TopUpNet `:4003`, NetCo `:4004`, and the control API `:4000`. Set `NETCO_PORT=off` to disable NetCo. `DB_PATH` defaults to `./data/mock-billers.sqlite`; use `:memory:` for tests. The sample secrets and biller keys in `config.ts` are test-only.

`check:isolation` first verifies that each biller health response reports a distinct process ID. It then deliberately blocks each biller's event loop in turn while sending read-only requests to the other three, and reports per-request latency, status, and peers exceeding the configured latency limit. It requires the control API and all four listeners to be running.

The script defaults to `http://127.0.0.1:4000` through `:4004`. Override URLs with `MOCK_CONTROL_URL`, `ELECTROCO_BASE_URL`, `AQUACO_BASE_URL`, `TOPUPNET_BASE_URL`, and `NETCO_BASE_URL`. Set `CONTROL_TOKEN` if the control API is protected. `ISOLATION_BLOCK_MS` (default `1500`), `ISOLATION_PEER_LIMIT_MS` (default `500`), and `ISOLATION_REQUEST_TIMEOUT_MS` (default `10000`) tune the check. The control API's `block_event_loop_ms` behavior is deliberately limited to 10 seconds.

The CLI requires a file-backed `DB_PATH` so all worker processes can share state; `:memory:` is supported only by the in-process test factory.

The supported settings and defaults are parsed and validated in [`src/config.ts`](./src/config.ts). Useful local overrides:

```powershell
$env:BIND_HOST = "127.0.0.1"
$env:DELAY_SCALE = "0"
$env:REQUEST_LOG = "off"
pnpm --filter mock-billers start
```

## Endpoints

- ElectroCo: `/v1/bills`, `/v1/payments`, `/v1/settlements` and signed v2 equivalents under `/v2`.
- AquaCo: SOAP-style XML at `POST /ws`, settlement CSV at `GET /settlements`.
- TopUpNet: `POST /v1/topups`, status by reference, callback delivery and settlement CSV.
- NetCo: CSV batch upload and result retrieval under `/v1/batches`.
- All billers: `GET /health`.
- Control API: `/__control/health`, behavior rules, reset, bills, payments, request history, callbacks, settlement overrides, and clock.

If `CONTROL_TOKEN` is configured, send it as `X-Control-Token` on every control request. Keep the control listener private; the Compose mapping binds it only to host loopback.

## Repro recipes

Slow ElectroCo after it has processed the payment:

```sh
curl -X POST localhost:4000/__control/behaviors -H "content-type: application/json" -d "{\"biller\":\"ELECTROCO\",\"operation\":\"pay\",\"delay_ms\":12000,\"delay_mode\":\"after\",\"remaining\":1}"
```

Make AquaCo refuse the next matching payment:

```sh
curl -X POST localhost:4000/__control/behaviors -H "content-type: application/json" -d "{\"biller\":\"AQUACO\",\"account_ref\":\"WA-100245\",\"fail_with\":\"AQ-102\"}"
```

Cause two TopUpNet callback deliveries:

```sh
curl -X POST localhost:4000/__control/behaviors -H "content-type: application/json" -d "{\"biller\":\"TOPUPNET\",\"reference\":\"PL-TEST-1\",\"callback_count\":2,\"callback_delay_ms\":300}"
```

Craft a settlement discrepancy:

```sh
curl -X POST localhost:4000/__control/settlement-overrides -H "content-type: application/json" -d "{\"biller\":\"ELECTROCO\",\"business_date\":\"2026-12-01\",\"mode\":\"ADD\",\"reference\":\"PL-EXTRA-1\",\"account_ref\":\"10000001\",\"amount\":\"350.00\",\"status\":\"PAID\"}"
```

Reset payments, callbacks, rules, overrides, and seeded bills:

```sh
curl -X POST localhost:4000/__control/reset -H "content-type: application/json" -d "{\"scope\":\"all\"}"
```

## Docker Compose

`docker compose up --build` runs the mock listeners alongside the API. Compose
stores SQLite state in the persistent `mockdata` volume at `/data/mock-billers.sqlite`;
outside Compose, `DB_PATH` defaults to `./data/mock-billers.sqlite`. The ElectroCo
v2 contract and other biller scenarios are exercised by this package's Vitest
tests. The control API is loopback-bound by Compose and should stay private.
