# 0018. Stateless bill inquiry with fee quoting and guarded provider calls

- Status: Accepted
- Date: 2026-12-16
- Issue: #55 (`P2-22`, FR-8)
- Modules: `apps/api/src/modules/bill-inquiry`,
  `apps/api/src/modules/biller-catalog`, `apps/api/src/modules/biller-integration`,
  `apps/api/src/modules/fees`, `apps/api/src/modules/audit`

## Context

FR-8 asks a customer or agent to see the current bill amount, PayLink service
fee and total payable amount before paying. The inquiry must reuse the existing
catalog validation, biller adapter boundary and fee calculator, but it must not
create a payment, change payment state, reserve wallet funds, write ledger
entries or dispatch bill-payment work.

The pre-existing payment sequence already treated bill inquiry and fee
calculation as a logical step, but there was no HTTP endpoint, no code-based
service lookup and no inquiry-specific error mapping. Biller responses can
contain sensitive fields (customer name, due date), and submitted values such
as meter or account numbers must not leak into logs or audit rows.

## Decision

### 1. A separate, stateless feature module

`BillInquiryService` lives in `modules/bill-inquiry` and composes public ports
from other modules:

- `CATALOG_INPUT_VALIDATION_PORT` validates the active biller/service and all
  customer input fields before any external call;
- `BILLER_ADAPTER_FACTORY` resolves the provider adapter by biller code;
- `FeeCalculationService` calculates the effective service fee from the active
  policy and promotion;
- `AUDIT_PORT` records a non-blocking audit outcome.

The module does not import `PaymentsModule`, `WalletsModule` or the outbox. A
successful inquiry returns a random UUID and an `expiresAt` no more than 30
seconds away, but does not persist a quote. Paying later remains the payment
creation flow's responsibility, which revalidates inputs and enforces catalog
minimum/maximum limits.

### 2. Stable service codes in the catalog

`catalog.biller_services` now has a required `code` with unique
`(biller_id, code)`. `CatalogInputValidationPort.validateInputsByCode` resolves
the active biller/service pair without changing the existing id-based admin
and legacy paths. The migration backfills existing rows with deterministic
`svc_<id-hex>` values before adding `NOT NULL` and the unique constraint.

### 3. One request, explicit validation order

`POST /v1/payments/inquiries` accepts a strict body with `billerCode`,
`serviceCode` and `customerInputs` (a string map). The controller is restricted
to `Customer` and `Agent` roles and returns `200` on success.

The service order is intentional:

1. Parse and reject malformed bodies with `400`.
2. Authenticate/authorize and apply the per-actor rate limit (`429` before any
   catalog or provider work).
3. Resolve the active catalog service and validate all inputs, returning `422`
   with violations without calling the biller.
4. Resolve the adapter by code and run `inquire`.
5. On `FOUND`, calculate the effective fee and total using shared `Money`
   decimal strings. Catalog min/max are not enforced at inquiry; the payment
   flow enforces them at payment time.

### 4. Safe error translation

Provider and catalog details never appear in responses. The mapping is:

| Condition | HTTP | Code |
|---|---|---|
| Malformed request body | 400 | validation error |
| Invalid/missing input fields | 422 | `CATALOG_INVALID_INPUT_FIELDS` |
| Unknown or disabled biller/service | 404 | `BILL_INQUIRY_SERVICE_UNAVAILABLE` |
| Bill not found at biller | 404 | `BILL_INQUIRY_BILL_NOT_FOUND` |
| Biller has no live inquiry | 422 | `BILL_INQUIRY_NOT_SUPPORTED` |
| Biller unavailable, adapter missing or fee policy missing | 502 | `BILL_INQUIRY_BILLER_UNAVAILABLE` / `BILL_INQUIRY_FEE_UNAVAILABLE` |
| Actor over inquiry rate limit | 429 | `BILL_INQUIRY_RATE_LIMITED` |

Unknown and disabled catalog targets share one message ("The selected biller
or service is unknown or unavailable.") so the endpoint does not reveal which
part of a disabled/unknown pair failed. A new `RATE_LIMITED` domain error kind
maps to HTTP `429` in `GlobalExceptionFilter`.

### 5. Fee rules and response shape

`FeeCalculationService` remains the only fee authority: electricity and water
use their fixed EGP policy, mobile uses its percentage-with-minimum policy,
internet uses its tiered policy, and an active biller promotion reduces the
effective fee to `0.00`. Fee and total are computed with `Money.add` and
`round(2)`; no JavaScript floating-point arithmetic is used for money.

The response contains only:

`inquiryId`, `billerCode`, `serviceCode`, optional `billerReference`,
`billAmount`, `serviceFee`, `totalAmount`, `currency`, `status: "success"` and
`expiresAt`. Biller-only fields (`customerName`, `dueDate`) and the submitted
`customerInputs` are deliberately omitted.

### 6. Sensitive data and short-lived quotes

No customer input, biller payload or quote is stored or cached, so there is no
at-rest inquiry copy to encrypt or expire. Safeguards are applied at the
boundaries instead:

- request validation runs before provider calls and rejects extra fields;
- logs include only `inquiryId`, actor id, biller code, service code, outcome,
  error code and duration;
- audit rows include allowlisted outcome metadata (amounts, reference-provided
  boolean, promotion flag), never customer inputs, customer names or due dates;
- response quote lifetime is capped at 30 seconds (`expiresAt`), prompting a
  fresh inquiry rather than treating sensitive provider data as indefinitely
  valid.

Transport-level encryption and bearer authentication protect the API in
deployment in the same way as the rest of the service.

### 7. Observability and per-actor rate limiting

Successful and failed inquiries emit structured application logs and a
`bill.inquiry.completed` / `bill.inquiry.failed` audit event. An audit failure
is logged and never fails a successful quote. Rate-limited callers are logged
and rejected without touching the catalog or provider; they are not audited, to
avoid turning abuse into unbounded audit writes.

Rate limiting is an in-memory fixed window keyed by authenticated actor id,
defaulting to 20 requests per 60 seconds, implemented behind the
`InquiryRateLimiter` port. It protects the server before expensive validation
and external calls without adding a dependency. The implementation is
process-local; a multi-instance deployment must replace the adapter with a
shared store while keeping the same port.

## Consequences

- Customers and agents get a single safe endpoint returning amount, fee and
  total with a short-lived quote; no payment or wallet table is modified.
- Provider-specific protocols remain inside `biller-integration`; adding a
  biller that supports inquiry needs only its adapter registration and catalog
  service row.
- Inquiry errors are stable and user-safe, and support/operations can trace
  outcomes through audit rows without seeing sensitive inputs.
- The catalog migration adds `serviceCode` to admin/service contracts and
  requires existing callers to provide a stable code for new services; the
  migration values preserve legacy rows.
- The process-local rate limiter is a known single-instance limitation and must
  be backed by shared state before horizontal scaling.

## Alternatives considered

- **Store an inquiry quote and reference it at payment time** — rejected for
  this issue: it adds expiry/encryption/storage state and risks stale quotes;
  payment creation will revalidate inputs and amounts instead.
- **Enforce catalog min/max during inquiry** — rejected: FR-8 is quoting the
  biller's current bill; payment validation owns payment limits.
- **Return 403/400 to distinguish unknown vs disabled billers** — rejected:
  it leaks catalog status to unauthenticated probing and does not help the
  caller; one safe wording is sufficient.
- **Return the raw adapter response** — rejected: provider payloads are not a
  public contract and can include sensitive customer data.
- **Add `@nestjs/throttler` or Redis immediately** — rejected: no throttler
  dependency exists in this codebase and the first deployment is a single
  process; the port keeps the upgrade path open.
