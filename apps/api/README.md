# PayLink API

NestJS 12 + Drizzle/PostgreSQL backend for PayLink: accounts and auth, wallets
and the append-only ledger, biller catalog, biller integration adapters,
payments and biller outcomes, fees and promotions, notifications, audit,
outbox and settlement-file ingestion.

## Checks (from a fresh checkout)

Workspace packages are built automatically before lint, tests and type checks;
no manual build step is required.

```sh
pnpm install --frozen-lockfile
pnpm --filter api lint             # oxlint --type-aware; 0 warnings
pnpm --filter api test             # vitest unit/integration suite
pnpm --filter api check-types      # tsc --noEmit
pnpm --filter api build            # nest build
pnpm --filter api openapi:generate # write docs/openapi.json from Nest metadata
pnpm --filter api openapi:check    # fail if docs/openapi.json drifts from code
pnpm --filter api test:e2e         # requires Docker (Postgres + RabbitMQ testcontainers)
```

Focused e2e run:

```sh
pnpm --filter api test:e2e -- test/app.e2e-spec.ts
```

The `build:deps` script builds `@repo/contracts` and `@repo/shared-kernel` and
runs before `lint`, `test`, `test:e2e` and `check-types`. `pnpm check-types` at
the repository root covers the API as well.

## Configuration

Runtime configuration is loaded from environment variables (see `.env` and
`docker-compose.yml` at the repository root). Do not commit secrets. Existing
variable names are stable and shared with `docker-compose` and the mock biller
servers; keep them unchanged when moving code between modules.

## Layout

```text
src/
  common/        auth, filters, swagger, errors
  config/        config validation and loaders
  database/      connection, health probe, migration runner
  messaging/     RabbitMQ publisher, consumer, scheduler behind ports
  modules/
    accounts/          registration, login, current account, verification
    audit/             append-only audit log port and Drizzle adapter
    biller-catalog/    public catalog read + admin write model
    biller-integration/ provider adapters, configs and provider protocols
    fees/              fee rules, calculation and promotions
    fraud/             payment eligibility and account limits
    notifications/     templates, channels and notification repository
    outbox/            transactional outbox writer, relay and read ports
    payments/          payment aggregate, idempotency, outcome handler
    reconciliation/    settlement-file ingestion and storage
    settings/          limits provider
    wallets/           wallets and the append-only wallet ledger
```

Each feature module exposes only its public surface through
`src/modules/<feature>/index.ts`. See
[AGENTS.md](./AGENTS.md) for the full module and dependency rules, and
`src/modules/<feature>/README.md` for module-specific notes.

## Money path

Every biller outcome (callback, sync response, re-query, reconciliation) must
converge through `BillerOutcomeHandler` in `payments`: status transition,
hold capture/release, audit and outbox in one transaction. Provider-specific
protocols (outbound adapters, inbound callback verification, settlement file
formats and provider URLs) belong in `biller-integration`.

## Documentation

- [OpenAPI specification (generated)](../../docs/openapi.json) — implemented routes & schemas
- [Requirements](../../docs/requirements.md) — project scope and functional requirements
- [Architecture quality analysis](../../docs/architecture-quality-analysis.md)
- [Design pattern catalogue](../../docs/design-pattern-catalogue.md)
- [Final project report](../../docs/final-report.md)
- [ElectroCo v2 change report](../../docs/electroco-v2-change-report.md)
- [Architecture decisions](../../docs/adr)
- Swagger UI: `/docs`, JSON: `/docs-json`
