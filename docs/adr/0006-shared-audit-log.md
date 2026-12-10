# 0006. Shared append-only audit log and AuditPort

- Status: Accepted (Amended for General-Purpose Audit Logging on 2026-12-09)
- Date: 2026-12-06

## Context

#33 requires registration and verification to be audited. #34 and #35 require holds, captures and releases to be audited. #36 completes the shared Audit module as a **general-purpose, cross-cutting audit log** covering identity/registration, authentication security events, wallet and payment money movements, and administrative catalog configuration changes across the entire application.

If modules invent local tables (like the early `catalog.audit_events` or a wallet-local `wallet.audit_events`), the audit trail fragments and each module duplicates append-only guarantees, envelope validation, and secret protection. FR-25 needs one durable, append-only trail shared across all feature categories.

## Decision

### 1. One shared audit module and table (`audit.audit_log`)

`src/modules/audit` owns the `audit` PostgreSQL schema and `audit.audit_log`:

| Column | Type | Notes |
|---|---|---|
| `id` | `uuid PK` | Generated UUID |
| `action` | `varchar(100) NOT NULL` | Stable namespaced identifier, e.g. `account.customer.registered` |
| `entity_type` | `varchar(50) NOT NULL` | Affected entity type |
| `entity_id` | `text NOT NULL` | Affected entity identifier as text |
| `actor_id` | `varchar(200)` | Authenticated principal id, or `NULL` for system/unauthenticated actions |
| `actor_type` | `varchar(16) NOT NULL DEFAULT 'SYSTEM'` | `USER`, `ADMIN`, or `SYSTEM` (enforced by CHECK constraint) |
| `reason` | `text` | Optional general reason; mandatory validation supported via `requireReason` |
| `details` | `jsonb NOT NULL DEFAULT '{}'` | Structured event metadata; validated against secrets/unsafe values |
| `correlation_id` | `varchar(128)` | Optional identifier correlating related events across modules |
| `created_at` | `timestamptz NOT NULL DEFAULT now()` | Immutable creation timestamp |

The table has an append-only trigger (`audit_log_immutable`, `SQLSTATE 55000`) rejecting all `UPDATE` and `DELETE` statements.

The earlier `catalog.audit_events` table is consolidated into `audit.audit_log` (with existing rows backfilled before dropping `catalog.audit_events`), so `biller-catalog` uses the exact same `AuditPort` and `AuditTransactionFactory` as `accounts`, `wallets`, and `payments`.

### 2. Envelope validation and sensitive-data protection

`AuditModule` validates the common envelope in `domain/audit-event.ts` before any insert:

- `action`, `entityType`, and `entityId` must be non-empty bounded text;
- `actorType` must be `USER`, `ADMIN`, or `SYSTEM`, and `USER`/`ADMIN` events require a non-null `actorId`;
- `reason` cannot be blank whitespace and is mandatory when `AuditRecordOptions.requireReason` is `true`;
- `details` must be a bounded, JSON-serializable plain object and is rejected if it contains sensitive keys (`password`, `passwordHash`, `secret`, `token`, `accessToken`, `refreshToken`, `apiKey`, `privateKey`, `authorization`, `cvv`, `pin`, `cardNumber`, etc.) or credential patterns (`$scrypt$`, PEM keys, raw Bearer JWTs).

Owning feature modules retain business-specific validation and decide which operations require a mandatory justification.

### 3. Transaction policy: state changes vs. independent security events

The Audit module **never opens or owns** a caller's database transaction. Two explicit modes distinguish transactional business mutations from security failures:

1. **Transactional state changes (`AUDIT_TRANSACTION_FACTORY`)**
   - Callers bind an `AuditPort` to their active unit of work via `AuditTransactionFactory.forTransaction(tx)`.
   - Used for all database state changes: customer registration (`account.customer.registered`), verification changes (`account.verification.changed`), wallet creation (`wallet.created`), ledger transactions (`wallet.ledger_transaction.created`), holds (`wallet.hold.succeeded`), captures (`wallet.hold.captured`), releases (`wallet.hold.released`), payment outcomes (`payment.outcome.applied`), and catalog admin actions (`catalog.*`).
   - Guarantees: a failed audit write rolls back the business mutation, and a rolled-back business mutation never leaves an orphan audit row.

2. **Independent security events (`AUDIT_PORT`)**
   - Failed security attempts that do not belong to a successful state-changing database transaction — such as failed login attempts (`account.login.failed` for `INVALID_CREDENTIALS` or `ACCOUNT_BLOCKED`) — **must not** be written inside a transaction that rolls back when the request is rejected with `401` or `403`.
   - Instead, they call `AUDIT_PORT` directly (backed by the pooled database connection, independent of any caller transaction), committing the security record immediately before returning the authentication/authorization rejection.
   - Infrastructure write failures on security-event logging are logged without masking the `401`/`403` rejection (and never issue a token), while envelope validation errors still fail loudly.

### 4. Architectural boundary

- `AuditModule` never depends on `accounts`, `wallets`, `payments`, `biller-catalog`, or any other feature module.
- All feature modules depend on `AuditModule` strictly through `modules/audit/index.js`.
- Actor identity always originates from trusted application/authentication context (`@CurrentUser()` or authenticated principal), never from untrusted request payloads.

## Consequences

- One append-only `audit.audit_log` table and one `AuditPort` contract serve every feature category.
- State-changing mutations and their audit records are atomic via `AuditTransactionFactory.forTransaction(tx)`.
- Security failures persist reliably via `AUDIT_PORT` without being lost to transaction rollbacks.
- Secrets and credentials are blocked at the audit boundary regardless of caller module.
