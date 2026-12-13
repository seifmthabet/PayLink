# PayLink

## Project Overview

PayLink is a TypeScript monorepo application containing a backend API service built with NestJS and Drizzle ORM, backed by a PostgreSQL database. The repository is organized as a workspace managed by Turborepo and pnpm, with containerized local orchestration provided by Docker Compose.


## Quick Start

```bash
cp .env.example .env && docker compose up --build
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
│   └── api/                  # NestJS backend application
│       ├── drizzle/          # Drizzle SQL migrations and snapshots
│       ├── src/              # Application source code
│       │   ├── common/       # Auth, error filters, health check, pipes, swagger
│       │   ├── config/       # Env validation and typed configuration
│       │   ├── database/     # Shared database connection, lifecycle, and health port
│       │   ├── messaging/    # Shared RabbitMQ / in-memory messaging ports & adapters
│       │   ├── modules/      # Hexagonal feature modules (accounts-wallet, biller-catalog, outbox, payments)
│       │   ├── app.module.ts # Composition root
│       │   └── main.ts
│       ├── test/             # Architecture and end-to-end test suites
│       ├── Dockerfile        # Container build definition for API service
│       ├── drizzle.config.ts # Drizzle ORM configuration
│       └── package.json
├── packages/
│   ├── config/               # Shared TypeScript configuration
│   ├── contracts/            # Shared payment, event, and adapter contracts
│   └── shared-kernel/        # Framework-agnostic Money, Clock, and domain error primitives
├── docs/                     # Requirements, ADRs, design diagrams, OpenAPI spec, prompt log
├── .env.example              # Template for environment configuration
├── docker-compose.yaml       # Container definitions for api, db, and rabbitmq services
├── package.json              # Root workspace package configuration
├── pnpm-workspace.yaml       # pnpm workspace definition
└── turbo.json                # Turborepo task pipeline configuration
```

## Environment Setup

The application relies on configuration values defined in an environment file.

1. Create a local `.env` file in the project root by copying the provided template:
   ```bash
   cp .env.example .env
   ```
2. If running or developing the API service directly on the host machine outside Docker, also copy the template into the `apps/api` directory:
   ```bash
   cp .env.example apps/api/.env
   ```

> Please refer to `.env.example` for the full list of required and optional environment variables and their recommended configurations.

## Installation and Startup Instructions

### Running with Docker Compose (Recommended)

To build the images and start all containerized services together:

```bash
docker compose up --build
```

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

The `docker-compose.yaml` file configures three services:

| Service    | Image / Build Context              | Port (Host:Container)          | Description                                                        |
| ---------- | ---------------------------------- | ------------------------------ | ------------------------------------------------------------------ |
| `api`      | Built from `./apps/api/Dockerfile` | `3000:3000`                    | NestJS application service (depends on `db` and `rabbitmq` health) |
| `db`       | `postgres:18-alpine`               | `5432:5432`                    | PostgreSQL database with persistent volume and health check        |
| `rabbitmq` | `rabbitmq:4-management-alpine`     | `5672:5672`, `15672:15672`     | RabbitMQ broker + management UI with persistent volume/healthcheck |

## Available API Endpoints

Once the API service is running, the following HTTP endpoints are exposed on port 3000:

- `GET /health` — Health check route returning `{ status, timestamp, checks: { database, rabbitmq } }` (`200` when healthy, `503` when dependencies are down)
- `GET /docs` and `GET /docs-json` — Swagger UI and OpenAPI JSON specification
- `POST /v1/admin/reconciliation/run` — Admin-only manual reconciliation trigger; requires a valid `businessDate` and returns `202 Accepted`

## Settlement Reconciliation

The API publishes a `reconciliation.run` event daily at 01:00 in `TZ_BUSINESS` (defaults to `Africa/Cairo`) for the previous calendar date in that timezone. The event is processed through the durable `reconciliation.run` queue; its consumer uses the read-only settlement report and sends `RECONCILED_NOT_FOUND` outcomes only for `UNKNOWN` payments missing from an ingested biller file. Payment and wallet state changes are handled by the Payments module's `BillerOutcomeHandler`.

Administrators can queue a run for a specific date with:

```http
POST /v1/admin/reconciliation/run
Authorization: Bearer <admin-token>
Content-Type: application/json

{"businessDate":"2026-12-12"}
```

See [docs/reconciliation.md](docs/reconciliation.md) for run behavior and operational details.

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

The RabbitMQ integration in `apps/api/src/messaging` consists of:

- **Broker:** RabbitMQ 4 (`rabbitmq:4-management-alpine`)
- **Host Ports:** `5672` (AMQP) and `15672` (Management UI)
- **Persistence:** Stored in a named Docker volume (`rabbitmq-data`) mounted at `/var/lib/rabbitmq`
- **Health Check:** Monitored using `rabbitmq-diagnostics -q ping` in Compose and checked via AMQP in `GET /health`
- **Topology (declared automatically at startup):**
  - Exchanges: `paylink.events` (`topic`), `paylink.jobs` (`direct`), and `paylink.dlx` (`direct`)
  - Queues: `notification.payment` (bound to `paylink.events`), `payment.requery` (bound to `paylink.jobs`), and `reconciliation.run` (bound to `paylink.events`)
  - Dead Letter Queues: `notification.payment.dlq`, `payment.requery.dlq`, and `reconciliation.run.dlq` (bound to `paylink.dlx`)
  - Delayed Jobs: `RabbitMqJobScheduler` routes delayed jobs through per-delay TTL queues (`<queue>.delay.<delayMs>`) that dead-letter into `paylink.jobs` upon TTL expiration
- **Driver Selection:** Uses `RabbitMqEventPublisher`, `RabbitMqJobScheduler`, and `RabbitMqMessageConsumer` when `RABBITMQ_URL` is set, and falls back to in-memory implementations when `RABBITMQ_URL` is omitted
- **Transactional Outbox & Idempotent Consumers:** `src/modules/outbox` persists domain events in `messaging.outbox_messages` inside the caller's database transaction (`OUTBOX_WRITER`) and relays committed rows through `EVENT_PUBLISHER` using `FOR UPDATE SKIP LOCKED` when RabbitMQ is enabled. Consumers subscribe via `MESSAGE_CONSUMER` on dedicated consumer channels with `prefetch` (`RABBITMQ_PREFETCH`, default `10`) and manual ACKs, validate incoming `Envelope` payloads, atomically record `(consumer_name, message_id)` in `messaging.processed_messages` (`PROCESSED_MESSAGE_STORE`) within the same PostgreSQL transaction, apply bounded delayed retries (`<queue>.retry.delay.<ms>`), and route malformed or exhausted messages (`requeue=false`) to `.dlq` queues.

## How to Stop the Application

To stop and remove containers created by Docker Compose:

```bash
docker compose down
```

To stop containers and also remove the persistent database volume:

```bash
docker compose down -v
```
