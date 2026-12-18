# PayLink

## Project Overview

PayLink is a TypeScript monorepo application containing a backend API service built with NestJS and Drizzle ORM, backed by a PostgreSQL database. The repository is organized as a workspace managed by Turborepo and pnpm, with containerized local orchestration provided by Docker Compose.


## Quick Start

From a fresh checkout, install dependencies and start the full demo stack with these commands:

```bash
pnpm install --frozen-lockfile
./scripts/demo-up.sh
```

The second command builds and starts PostgreSQL, RabbitMQ, mock billers, migrations, idempotent seed data, the API, notifications worker, and web client. Docker and Docker Compose, Node.js 24+, and pnpm 12.25.1+ must already be installed.

The script creates `apps/api/.env` from `.env.example` when it is missing, builds and starts Docker Compose, waits for health, and prints the demo logins. It is safe to rerun; migrations and seed data are idempotent and do not reset existing data.

- Web: http://localhost:8080
- API: http://localhost:3000 (health: http://localhost:3000/health)
- Demo logins (password `password123`): customer `CUST-1001` (wallet `5000.00 EGP`), agent `AGENT-2001` (wallet `5000.00 EGP`), support `SUPPORT-3001`, admin `ADMIN-4001`.
- Re-run only the seed: `docker compose run --rm seed`
- Seed data includes the demo accounts, wallets, catalog services (`ELECTROCO` prepaid/postpaid, `AQUACO` water, `TOPUPNET` airtime, `NETCO` internet) and mock billers.

For a manual start without the helper script:

```bash
cp .env.example apps/api/.env && docker compose up -d --build
```
## Technology Stack

- **Runtime:** Node.js (>= 24)
- **Package Manager:** pnpm (>= 12.25.1, `pnpm@12.26.0`)
- **Monorepo Orchestration:** Turborepo
- **Backend Framework:** NestJS (v12)
- **Database:** PostgreSQL (v18-alpine)
- **Messaging Broker:** RabbitMQ (`rabbitmq:4-management-alpine`) with `amqplib`
- **ORM / Database Tooling:** Drizzle ORM (`drizzle-orm`, `drizzle-kit`) with `node-postgres` (`pg`)
- **Observability:** NestJS Observe (`@nestjs/observe`)
- **Testing:** Vitest & Supertest
- **Linting & Code Formatting:** Oxlint & Prettier
- **Containerization:** Docker & Docker Compose

## Prerequisites

Ensure the following tools are installed on your system:

- [Docker](https://docs.docker.com/get-docker/) and [Docker Compose](https://docs.docker.com/compose/)
- [Node.js](https://nodejs.org/) (version 24 or later)
- [pnpm](https://pnpm.io/) (version 12.25.1 or later)

## Project Structure

```text
PayLink/
├── apps/
│   ├── api/                  # NestJS backend application
│   │   ├── drizzle/          # Drizzle SQL migrations and snapshots
│   │   ├── src/              # Application source code
│   │   │   ├── common/       # Auth, error filters, health check, pipes, swagger
│   │   │   ├── config/       # Env validation and typed configuration
│   │   │   ├── database/     # Compatibility re-exports over @repo/database
│   │   │   ├── messaging/    # Compatibility re-exports over @repo/messaging
│   │   │   ├── modules/      # Hexagonal feature modules (accounts, wallets, payments, billers, reconciliation)
│   │   │   ├── app.module.ts # Composition root
│   │   │   └── main.ts
│   │   ├── test/             # Architecture and end-to-end test suites
│   │   ├── Dockerfile        # Container build definition for API service
│   │   ├── drizzle.config.ts # Drizzle ORM configuration
│   │   └── package.json
│   ├── notifications-worker/ # Dedicated asynchronous SMS/push delivery worker
│   │   ├── src/              # Worker composition root, consumer, retry publisher, health controller
│   │   ├── test/             # Real PostgreSQL/RabbitMQ worker integration tests
│   │   ├── Dockerfile        # Container build definition for the worker service
│   │   └── package.json
│   └── mock-billers/         # Local ElectroCo/AquaCo/TopUpNet/NetCo mock services
├── packages/
│   ├── config/               # Shared TypeScript configuration
│   ├── contracts/            # Shared payment, event, and adapter contracts
│   ├── database/             # Shared PostgreSQL module, health checks, and config
│   ├── messaging/            # Shared RabbitMQ client, topology, consumers, and in-memory ports
│   ├── notifications/        # Shared notification domain, templates, retries, persistence, and stubs
│   └── shared-kernel/        # Framework-agnostic Money, Clock, and domain error primitives
├── docs/                     # Requirements, ADRs, reports, design diagrams, OpenAPI spec, prompt log
├── .env.example              # Template for environment configuration
├── docker-compose.yaml       # Container definitions for api, notifications-worker, db, rabbitmq, migrate, mock-billers, and web
├── package.json              # Root workspace package configuration
├── pnpm-workspace.yaml       # pnpm workspace definition
└── turbo.json                # Turborepo task pipeline configuration
```

## Environment Setup

The demo helper creates `apps/api/.env` from `.env.example` when needed. For
manual/API development, copy the template to `apps/api/.env`; Compose reads the
API environment from that location. Keep local secrets out of version control.
See `.env.example` for the supported variables and safe development defaults.

## Installation and Startup Instructions

### Running with Docker Compose

To build the images and start all containerized services together:

```bash
docker compose up --build
```

This runs the same full stack without the helper's bounded health wait and demo
login summary. For the stranger-friendly path, use the two-command Quick Start.

### Running Locally with pnpm

If you prefer to run services natively on the host:

1. Install all dependencies across the monorepo:
   ```bash
   pnpm install
   ```
2. Start the database container via Docker Compose:
   ```bash
   docker compose up -d db
   ```
3. Run the development server:
   ```bash
   pnpm dev
   ```
   Or build all packages:
   ```bash
   pnpm build
   ```

## Docker Compose Services and Ports

The `docker-compose.yaml` file configures these services:

| Service                | Image / Build Context                             | Port (Host:Container)      | Description                                                                                                  |
| ---------------------- | ------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `api`                  | Built from `./apps/api/Dockerfile`                | `3000:3000`                | NestJS API (payments, outbox relay, auth, health); does not consume `notification.payment`                    |
| `notifications-worker` | Built from `./apps/notifications-worker/Dockerfile` | Internal `3001` health only | Sole consumer of `notification.payment`; sends SMS/push stubs, routes retryable failures through TTL wait queues |
| `migrate`              | Built from `./apps/api/Dockerfile`                | —                          | One-shot `pnpm db:migrate`; seed, worker and API wait for successful completion                               |
| `seed`                 | Built from `./apps/api/Dockerfile`                | —                          | One-shot idempotent demo seed (`pnpm seed`); runs after `migrate` and before API/worker                        |
| `db`                   | `postgres:18-alpine`                              | `5432:5432`                | PostgreSQL database with persistent volume and health check                                                   |
| `rabbitmq`             | `rabbitmq:4-management-alpine`                     | `5672:5672`, `15672:15672` | RabbitMQ broker + management UI with persistent volume/healthcheck                                            |
| `mock-billers`         | Built from `./apps/mock-billers/Dockerfile`       | `4000-4004`                | Local biller mock services and control API                                                                    |
| `web`                  | Built from `./apps/web/Dockerfile`                 | `8080:80`                  | Static web frontend                                                                                           |

## Notifications Worker

`apps/notifications-worker` is a dedicated NestJS process extracted from the API so notification delivery failures can never affect payment or wallet state. It imports shared code from `@repo/notifications`, `@repo/messaging`, `@repo/database`, and `@repo/contracts`; it does not import runtime code from `apps/api`.

- **Queue:** Consumes `notification.payment` (bound to `paylink.events` with `#`) as consumer `notifications-worker`, with manual ACK and configurable prefetch (`NOTIFICATIONS_PREFETCH`, default `5`).
- **Retry policy:** Initial attempt plus `NOTIFICATIONS_MAX_RETRIES` retries (default `3`, so `4` total attempts). Retryable failures are persisted as `failed` and published with publisher confirms to stage wait queues `notification.payment.wait.<stage>.<delayMs>` (defaults `60000,300000,900000` ms via `NOTIFICATIONS_RETRY_DELAYS_MS`). Queue-level `x-message-ttl` dead-letters expired messages back to `notification.payment` with `x-notification-retry-count` set to the retry stage.
- **Failure classification:** The failed `NotificationDeliveryResult` carries `retryable: boolean`. Permanent failures bypass wait queues and mark the notification `undelivered` immediately. Retryable failures are marked `undelivered` after attempt 4; the final message is ACKed with no new wait-queue message. Invalid messages or retry headers route to `notification.payment.dlq`.
- **Idempotency:** Notification rows and append-only `notification_attempts` are the authority. Row locks (`SELECT ... FOR UPDATE`) serialize concurrent delivery for the same notification, and terminal `sent`/`undelivered` rows are never overwritten. The worker deliberately does not use `messaging.processed_messages` because retries reuse the same `messageId`; at-least-once delivery is preserved and exactly-once is not claimed.
- **Health:** `GET /health` on the worker's internal port (`NOTIFICATIONS_WORKER_PORT`, default `3001`) reports PostgreSQL and RabbitMQ status with `200`/`503`. Compose healthchecks the worker internally; no host port is published.
- **Environment:** `DATABASE_URL` and `RABBITMQ_URL` are required in production (Compose supplies `db`/`rabbitmq` service hostnames), with `NOTIFICATIONS_WORKER_PORT`, `NOTIFICATIONS_PREFETCH`, `NOTIFICATIONS_MAX_RETRIES`, `NOTIFICATIONS_RETRY_DELAYS_MS`, `NOTIFICATIONS_SMS_ALWAYS_FAIL`, and `NOTIFICATIONS_SMS_FAILURE_MODE=retryable|permanent`. See `.env.example`.

## Troubleshooting and Verification

- **Worker health (Compose internal):** `docker compose exec notifications-worker node -e "fetch('http://127.0.0.1:3001/health').then((r)=>r.text()).then(console.log)"`
- **RabbitMQ topology/queues:** `docker compose exec rabbitmq rabbitmqctl list_queues name messages consumers` should show `notification.payment` with one consumer and the declared `notification.payment.wait.<stage>.<delayMs>` queues.
- **Notification state:** query `notifications.notifications` (`status`, `attempts`, `sent_at`) and `notifications.notification_attempts` (`attempt_number`, `status`, `error_code`, `provider_message_id`) in PostgreSQL.
- **Tests:** `pnpm --filter api test`, `pnpm --filter notifications-worker test`, `pnpm --filter notifications-worker test:e2e` (requires Docker for Testcontainers), `pnpm check-types`, `pnpm lint`, and `pnpm build`.
- **Read-heavy load check:** with the demo stack running and k6 installed, run `k6 run scripts/k6/read-heavy.js` (defaults to `http://127.0.0.1:3000` and demo customer `CUST-1001`; override with `BASE_URL`, `IDENTIFIER`, `PASSWORD`).
- **Deterministic failure checks:** set `NOTIFICATIONS_SMS_ALWAYS_FAIL=true` and `NOTIFICATIONS_SMS_FAILURE_MODE=retryable` (or `permanent`) and restart the worker to observe retry exhaustion or immediate `undelivered` without changing payment state.

## Available API Endpoints

Once the API service is running, the following HTTP endpoints are exposed on port 3000:

- `GET /health` — Health check route returning `{ status, timestamp, checks: { database, rabbitmq } }` (`200` when healthy, `503` when dependencies are down)
- `GET /docs` and `GET /docs-json` — Swagger UI and OpenAPI JSON specification

## Database Configuration

The database configuration in this project consists of:

- **Database Engine:** PostgreSQL 18 (`postgres:18-alpine`)
- **Database Name:** `paylink`
- **Default Database User:** `postgres`
- **Host Port:** `5432`
- **Persistence:** Stored in a named Docker volume (`db-data`) mounted at `/var/lib/postgresql`
- **Health Check:** Monitored using `pg_isready`
- **Application Integration:** Connected via NestJS `DatabaseModule` using a `pg` connection pool with Drizzle ORM
- **Migrations & Schemas:** Managed using Drizzle Kit (`apps/api/drizzle.config.ts`)

## Messaging Configuration (RabbitMQ)

The shared RabbitMQ integration in `packages/messaging` (with API compatibility re-exports in `apps/api/src/messaging`) consists of:

- **Broker:** RabbitMQ 4 (`rabbitmq:4-management-alpine`)
- **Host Ports:** `5672` (AMQP) and `15672` (Management UI)
- **Persistence:** Stored in a named Docker volume (`rabbitmq-data`) mounted at `/var/lib/rabbitmq`
- **Health Check:** Monitored using `rabbitmq-diagnostics -q ping` in Compose and checked via AMQP in `GET /health`
- **Topology (declared automatically at startup):**
  - Exchanges: `paylink.events` (`topic`), `paylink.jobs` (`direct`), and `paylink.dlx` (`direct`)
  - Queues: `notification.payment` (bound to `paylink.events` with `#`), `payment.requery` (bound to `paylink.jobs`), and `reconciliation.run` (bound to `paylink.jobs` with routing key `reconciliation.run`)
  - Dead Letter Queues: `notification.payment.dlq`, `payment.requery.dlq`, and `reconciliation.run.dlq` (bound to `paylink.dlx`)
  - Notification Retry Wait Queues: durable `notification.payment.wait.<stage>.<delayMs>` queues with `x-message-ttl` and default-exchange dead-lettering back to `notification.payment`
  - Delayed Jobs: `RabbitMqJobScheduler` routes delayed jobs through per-delay TTL queues (`<queue>.delay.<delayMs>`) that dead-letter into `paylink.jobs` upon TTL expiration
- **Driver Selection:** Uses `RabbitMqEventPublisher`, `RabbitMqJobScheduler`, and `RabbitMqMessageConsumer` when `RABBITMQ_URL` is set, and falls back to in-memory implementations in the API when `RABBITMQ_URL` is omitted (the dedicated worker requires `RABBITMQ_URL`)
- **Transactional Outbox & Idempotent Consumers:** `src/modules/outbox` persists domain events in `messaging.outbox_messages` inside the caller's database transaction (`OUTBOX_WRITER`) and relays committed rows through `EVENT_PUBLISHER` using `FOR UPDATE SKIP LOCKED` when RabbitMQ is enabled. Consumers subscribe via `MESSAGE_CONSUMER` on dedicated consumer channels with `prefetch` (`RABBITMQ_PREFETCH`, default `10`) and manual ACKs, validate incoming `Envelope` payloads, atomically record `(consumer_name, message_id)` in `messaging.processed_messages` (`PROCESSED_MESSAGE_STORE`) within the same PostgreSQL transaction, apply bounded delayed retries (`<queue>.retry.delay.<ms>`), and route malformed or exhausted messages (`requeue=false`) to `.dlq` queues. The notifications worker intentionally uses notification/attempt table state instead of `processed_messages` for idempotency because retry messages keep the original `messageId`.

## How to Stop the Application

To stop and remove containers created by Docker Compose:

```bash
docker compose down
```

To stop containers and also remove the persistent database volume:

```bash
docker compose down -v
```

## CI and Deployment

GitHub Actions runs lint, API coverage tests, notifications-worker unit tests,
type checks, OpenAPI checks, the workspace build, and API/worker image builds on
push and pull request. The API E2E suite is not currently part of that workflow.

The Compose deployment helper builds the stack, waits for API health (including
database and RabbitMQ checks), and rolls back to the previous image tag if the
deployment fails. To deploy from a persistent team machine, run
`bash scripts/deploy.sh` there; run `bash scripts/deploy.sh rollback` to restore
the previous recorded release. The GitHub deployment workflow is manually
triggered and runs on a temporary hosted runner, so it is not an automatic
persistent deployment from `main`.

For the Vercel multi-service draft, see [Vercel deployment notes](docs/vercel-deployment.md).
