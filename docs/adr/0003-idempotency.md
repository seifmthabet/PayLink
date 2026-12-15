# 0003. Idempotency keys and stored responses

- Status: Accepted
- Date: 2026-12-02

## Context

Payment requests are retried on flaky mobile networks and by clients that never
saw the first response. A retry must not create a second payment, make a second
hold, or call the biller twice. The API also needs to reject a client that
reuses the same key for a different request, because that usually means a bug
or a key collision.

The guarantee has to hold when duplicates arrive at the same instant, so it
cannot be implemented with a read-then-insert check in application code.

## Decision

Store idempotency keys in PostgreSQL in `idempotency_keys`, scoped by
`(user_id, key)` with a unique index. A row holds the request hash, an
`IN_PROGRESS`/`COMPLETED` state, a lease (`locked_until`), an expiry, and the
stored response (`response_status` + `response_body`).

`IdempotencyService.run` claims a key with a single
`INSERT ... ON CONFLICT (user_id, key) DO NOTHING RETURNING`:

- The winner runs the handler and stores its response.
- A duplicate with the same request hash replays the stored response without
  running the handler again.
- A duplicate with a different request hash fails with
  `409 IDEMPOTENCY_KEY_REUSED`.
- A duplicate that arrives while the first request is still running polls for
  up to five seconds, then replays or returns `409 IDEMPOTENCY_IN_PROGRESS`.
- A handler that throws releases the claim so the client can retry.
- An expired lease may be reclaimed, so a crashed request does not block the
  key forever.

Responses are stored for both success and returned error statuses, because the
first response is the contract for the key.

## Consequences

- The database unique index, not application code, enforces uniqueness; the
  parallel-request test runs against real PostgreSQL.
- The handler side effect and the `COMPLETED` update are not one transaction
  (the handler may call an external biller). If the process dies after the side
  effect but before completion, the lease can be reclaimed and the handler may
  run again. When payment persistence lands, the payment insert and the key
  completion should share a transaction or an outbox.
- Keys expire after 24 hours by default. `deleteExpired` is provided; a
  scheduled cleanup job is still to be added.
- The lease must be longer than the slowest expected handler. It is 30 seconds
  by default.
- **Schema placement exception (`public.idempotency_keys`):** Although the
  module convention places one PostgreSQL schema per feature module,
  `idempotency_keys` was introduced in `public` before the `payments` schema
  existed and intentionally remains in `public` until a dedicated, data-checked
  migration moves it into `payments`.
