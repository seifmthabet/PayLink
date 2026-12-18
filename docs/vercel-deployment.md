# Vercel multi-service deployment

The root [vercel.json](../vercel.json) is a deployment draft for the current
application boundaries. It defines three HTTP services and one daemon:

| Name | Runtime | Public route | Role |
| --- | --- | --- | --- |
| `web` | Vite | Catch-all after API routes | Browser application; calls API on the same origin |
| `api` | Vercel container | `/v1/*`, `/health`, `/docs*` | NestJS API |
| `mock-billers` | Vercel container | None | Private HTTP gateway to the local biller mock listeners |
| `notifications-worker` | Vercel daemon | None | Continuous RabbitMQ notification consumer |

## Internal bindings

- `api` calls `mock-billers` through the Vercel binding `MOCK_BILLERS_URL`.
  The API config maps that base URL to `/electroco`, `/aquaco`, `/topupnet`,
  and `/netco`; the mock gateway forwards those paths to the matching local
  listener port.
- `mock-billers` calls `api` through the `PAYLINK_API_URL` binding for signed
  TopUpNet callbacks.
- The browser uses public same-origin API routes. Browser code cannot use
  private service bindings.
- The worker uses PostgreSQL and RabbitMQ protocols, not HTTP service bindings.
  Set `DATABASE_URL` and `RABBITMQ_URL` to externally hosted services.

Vercel injects binding variables at runtime. Do not add values for
`MOCK_BILLERS_URL` or `PAYLINK_API_URL` in project settings.

## Required Vercel environment

Set `PORT=8080` for container HTTP routing and configure production secrets and
external infrastructure in Vercel's project environment settings:

- `DATABASE_URL` — managed PostgreSQL URL used by the API and worker.
- `RABBITMQ_URL` — reachable RabbitMQ URL used by the API and worker.
- `JWT_SECRET` — strong production secret.
- `TOPUPNET_CALLBACK_SECRET` — same callback secret configured for the mock.
- `ELECTROCO_API_VERSION`, `ELECTROCO_V2_KEY_ID`, and
  `ELECTROCO_V2_SECRET` when ElectroCo v2 is selected.

Do not use the development credentials from `.env.example` in a deployed
environment. Database migrations and demo seeding are separate one-shot
Compose services today; this draft does not yet define a Vercel migration job.

## Limits to review

Vercel Services and the Container Runtime are currently in beta. The worker is
modeled as a Daemon because it consumes RabbitMQ continuously; Vercel's Daemon
beta runs in production/custom environments, not preview, and has ephemeral
storage. The mock biller stores state in SQLite files, so separate or recycled
container instances do not share durable mock state. This configuration is
suitable only for a disposable demo until the mock state is externalized or the
mock service is hosted on persistent infrastructure.

`vercel dev` runs HTTP services but does not start daemons. Run the worker
container separately when checking the entire system locally.

See [Vercel Services](https://vercel.com/docs/services),
[service bindings](https://vercel.com/docs/services/bindings),
[Container Runtime](https://vercel.com/docs/functions/runtimes/container), and
[Daemons](https://vercel.com/docs/daemons) for current platform behavior.
