# Biller Integration

One adapter class per biller. Each adapter hides its biller's protocol (REST,
XML, async callbacks, batch files) behind the `BillerAdapter` port, and the
`BillerAdapterFactory` finds the right adapter by biller code.

See [ADR 0017](../../../../../docs/adr/0017-biller-integration-owns-provider-protocols.md)
for the boundary rule: `biller-integration` owns all outbound adapters, inbound
callback protocols, settlement sources, and provider credentials/config.

## HTTP routes

| Method & Path | Controller | Auth / Header | Responses |
| --- | --- | --- | --- |
| `POST /v1/callbacks/topupnet` | `TopUpNetCallbackController` | Public + `x-topupnet-signature` (`sha256=<hex>` over raw body) + replay window | `200` (`{ applied, duplicate, reason }`), `400` (malformed/stale), `401` (bad signature), `404` (unknown ref/biller), `409` (conflict, retryable), `422` (illegal transition/amount mismatch) |

Full generated contract: [docs/openapi.json](../../../../../docs/openapi.json).

```text
payment flow ──> BILLER_ADAPTER_FACTORY.forCode('ELECTROCO') ──> BillerAdapter
                                                                    │
                          inquire() · pay() · queryStatus()         ▼
                          canonical results only            ElectroCo adapter ──> mock / real biller
```

## What an adapter returns

Every adapter speaks the same vocabulary (`application/biller-adapter.types.ts`).

| Call          | Results                                                                            |
| ------------- | ---------------------------------------------------------------------------------- |
| `inquire`     | `FOUND` (with `amountDue` as `Money`), `NOT_FOUND`, `NOT_SUPPORTED`, `UNAVAILABLE` |
| `pay`         | `PAID`, `ACCEPTED_PENDING`, `REFUSED` (with a canonical `reasonCode`), `TIMEOUT`   |
| `queryStatus` | any `pay` result, or `NOT_FOUND`                                                   |

The rules in short: never throw for something a biller can do, never leak the
biller's own types, keep money exact, send the payment reference so repeating a
payment is safe, and treat a read timeout or a 5xx as `TIMEOUT` (unknown), not
as a failure. The full list is on the `BillerAdapter` interface.

## Adding a biller (hard case 8)

1. Write one class that implements `BillerAdapter` under
   `infrastructure/<biller>/`. Keep everything specific to the biller inside it.
2. Add the class to `BILLER_ADAPTER_CLASSES` in
   `infrastructure/biller-adapters.registry.ts`. That is the one registration line.
3. Write the adapter's spec and call the shared contract suite:

```ts
import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from '../../../../../test/contracts/biller-adapter.contract.js';

describeBillerAdapterContract('ElectroCo v1', async () => {
  // Start or reset the mock biller, build the adapter with a short timeout.
  return {
    adapter,
    knownAccountInputs: { meterNumber: '10000001' },
    unknownAccountInputs: { meterNumber: '00000000' },
    acceptedAmount: new Money('350.00', 'EGP'),
    arrange: async (scenario) => {
      /* ACCEPT, REFUSE, NO_ANSWER, UNREACHABLE */
    },
    dispose: async () => {
      /* stop servers */
    },
  };
});
```

For adapters with no durable dependencies, these are the only registration
steps. NetCo is the exception: it also wires a PostgreSQL-backed batch store and
worker in `BillerIntegrationModule`. `test/contracts/fake-biller.adapter.ts`
is a complete example in one small class.

## Implemented adapters

| Biller       | Class                                              | Protocol          | Status       |
| ------------ | -------------------------------------------------- | ----------------- | ------------ |
| ElectroCo v1/v2 | `infrastructure/electroco/electroco-v1.adapter.ts` and `electroco-v2.adapter.ts` | REST, JSON; v2 signed | done |
| AquaCo       | `infrastructure/aquaco/aquaco.adapter.ts`          | SOAP-style XML    | done (P2-31) |
| TopUpNet     | `infrastructure/topupnet/topupnet.adapter.ts`       | REST, JSON, async | done (P2-32) |
| NetCo        | `infrastructure/netco/netco.adapter.ts`            | daily CSV batch   | done (P2-34) |

### ElectroCo v1 and v2

The v1 wire contract is in `docs/design/electroco-v1-contract.md`. Select the
wire protocol at startup; v1 remains the default. The canonical adapter port is
unchanged by the v2 signing, field mapping, and piaster conversion. Settings
come from the environment and are checked at startup:

| Variable               | Default                 | Meaning                                                      |
| ---------------------- | ----------------------- | ------------------------------------------------------------ |
| `ELECTROCO_BASE_URL`   | `http://localhost:4001` | Where ElectroCo is. Compose sets `http://mock-billers:4001`. |
| `ELECTROCO_TIMEOUT_MS` | `10000`                 | How long to wait before the answer is `TIMEOUT` (FR-13).     |
| `ELECTROCO_API_VERSION` | `v1` | Select `v1` or `v2`. |
| `ELECTROCO_V2_KEY_ID` | `paylink-test` | Required for v2; must match the mock's configured key ID. |
| `ELECTROCO_V2_SECRET` | example value in `.env.example` | Required for v2; signing secret must match the mock. |

See the [ElectroCo v2 change report](../../../../../docs/electroco-v2-change-report.md)
for changed-file scope and mock-level verification limits.

The adapter spec runs the shared contract suite against an in-process stub on every
test run. To run the same suite against the real mock in `apps/mock-billers`:

```powershell
docker compose up -d mock-billers
$env:ELECTROCO_MOCK_URL = "http://localhost:4001"
pnpm exec vitest run --config ./vitest.config.e2e.ts test/electroco-mock.e2e-spec.ts
```

### AquaCo

AquaCo uses SOAP-style XML at `POST /ws`. The adapter serializes and parses the
XML internally and returns only canonical `BillerAdapter` results. It maps
`AQ-101`, `AQ-102`, and `AQ-103` to invalid-account, amount-not-accepted, and
already-paid refusals; other AquaCo error codes map to a generic refusal.
Timeouts and ambiguous server responses remain `TIMEOUT`, while connection
refusals are definitive `BILLER_UNAVAILABLE` results. Its 10-second default
timeout accommodates AquaCo's 2–4 second response delay.

| Variable            | Default                 | Meaning                                                        |
| ------------------- | ----------------------- | -------------------------------------------------------------- |
| `AQUACO_BASE_URL`   | `http://localhost:4002` | Where AquaCo is. Compose sets `http://mock-billers:4002`.      |
| `AQUACO_TIMEOUT_MS` | `10000`                 | How long to wait for the full SOAP response (1 to 120 000 ms). |

### TopUpNet

TopUpNet accepts a top-up at `POST /v1/topups` and answers `ACCEPTED_PENDING`;
the API keeps the payment at `SENT_TO_BILLER` until the signed callback arrives.
The callback route `POST /v1/callbacks/topupnet` is owned by this module: the
protocol adapter verifies the `x-topupnet-signature` HMAC-SHA256 header over the
raw JSON body, validates the wire schema and translates it to a canonical
`BillerCallbackEvent`. `payments` owns the rest: `ApplyBillerCallbackService`
resolves the reference, matches the biller and amount, and applies the outcome
through `BillerOutcomeHandler`. Duplicate `(biller, top-up id, status)` events
are logged and acknowledged as no-ops, and callback identity commits atomically
with payment settlement.

| Variable                   | Default                                | Meaning |
| -------------------------- | -------------------------------------- | ------- |
| `TOPUPNET_BASE_URL`        | `http://localhost:4003`                | TopUpNet endpoint; Compose uses `http://mock-billers:4003`. |
| `TOPUPNET_CALLBACK_URL`    | `http://localhost:3000/v1/callbacks/topupnet` | Callback URL sent with each top-up; Compose uses `http://api:3000/v1/callbacks/topupnet`. |
| `TOPUPNET_CALLBACK_SECRET` | `test-secret-topupnet-callback`        | Shared HMAC secret. Set the same value in the API and mock; production requires at least 32 bytes. |
| `TOPUPNET_CALLBACK_MAX_AGE_MS` | `86400000` (24 hours)              | Replay freshness window for callback `timestamp` (`|now - timestamp| <= maxAgeMs`, 1 ms to 7 days). |
| `TOPUPNET_TIMEOUT_MS`      | `10000`                                | Request timeout in milliseconds (1 to 120 000). |

The adapter contract and callback event format are implemented by the local
TopUpNet mock in `apps/mock-billers`. PostgreSQL integration tests verify that
concurrent duplicate callbacks capture a hold and publish/audit only once.

### NetCo

NetCo has no live inquiry. `pay()` records an idempotent payment row in
PostgreSQL and returns `ACCEPTED_PENDING`; it does not wait for the daily upload.
The worker uploads each completed business day's CSV at the configured local
time, polls the durable remote batch until its result is ready, validates that
the result rows exactly match the uploaded references, and applies each
confirmed outcome through `BillerOutcomeHandler`. Batch leases, upload files,
remote batch IDs, parsed outcomes, and unapplied payment outcomes survive API
restarts. Ambiguous uploads are retried with the same references, which the
NetCo endpoint deduplicates.

| Variable                         | Default                 | Meaning                                                                                            |
| -------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------- |
| `NETCO_BASE_URL`                 | `http://localhost:4004` | NetCo endpoint; Compose uses `http://mock-billers:4004`.                                           |
| `NETCO_TIMEOUT_MS`               | `10000`                 | Timeout for an upload or result request (1 to 120 000 ms).                                         |
| `NETCO_BATCH_UPLOAD_TIME`        | `00:00`                 | Daily upload time in 24-hour local business time.                                                  |
| `TZ_BUSINESS`                    | `Africa/Cairo`          | IANA business timezone used to group and schedule daily files.                                     |
| `NETCO_BATCH_POLL_INTERVAL_MS`   | `30000`                 | Result poll cadence.                                                                               |
| `NETCO_BATCH_RETRY_DELAY_MS`     | `60000`                 | Base delay for ambiguous upload and result retries.                                                |
| `NETCO_BATCH_MAX_RETRY_DELAY_MS` | `3600000`               | Maximum exponential retry delay.                                                                   |
| `NETCO_BATCH_LEASE_MS`           | `180000`                | PostgreSQL work lease for multiple API instances and crash recovery; must exceed the HTTP timeout. |

Apply the generated Drizzle migration before enabling the adapter. Daily queue
rows are not uploaded until their business date has elapsed and the configured
upload time has passed.
