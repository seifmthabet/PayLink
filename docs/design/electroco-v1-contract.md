# ElectroCo v1: wire contract

What PayLink sends to ElectroCo v1 and how every answer is turned into the
canonical results of the `BillerAdapter` port. Implemented by
`apps/api/src/modules/biller-integration/infrastructure/electroco/` (P2-30) and
imitated by the mock in `apps/mock-billers/src/billers/electroco-v1/` (P2-36).
The v2 change (P2-33) replaces only the adapter folder and its configuration.

**Transport:** HTTP, JSON. Amounts are **pounds as a decimal string with at
most 2 decimals** (`"350.00"`), never a JSON number. PayLink waits at most
`ELECTROCO_TIMEOUT_MS` (default 10 000 ms) for the whole answer and never follows a
redirect.

## 1. Bill inquiry

`GET /v1/bills?meter={meterNumber}`

```json
200  { "meterNumber": "12345678", "customerName": "Test Customer",
       "billId": "EB-12345678-202612", "amountDue": "350.00", "currency": "EGP",
       "dueDate": "2026-12-31" }

404  { "errorCode": "METER_NOT_FOUND", "message": "..." }
```

| ElectroCo answers | `inquire` returns |
|---|---|
| 200 with a positive `amountDue` (and `currency` EGP or missing) | `FOUND` with `amountDue` as `Money`, plus `billRef`, `customerName`, `dueDate` when present |
| 404 with `METER_NOT_FOUND` | `NOT_FOUND` |
| anything else: other status, 5xx, redirect, unreadable body, zero or negative amount, another currency, timeout, connection failure | `UNAVAILABLE` (nothing is at stake, so a retry is fine) |

## 2. Payment

`POST /v1/payments`

```json
{ "reference": "PL-1001", "meterNumber": "12345678", "amount": "350.00" }
```

- `reference` is PayLink's unique payment reference. ElectroCo **deduplicates on
  it**: sending the same reference again returns the first outcome and pays
  nothing twice (decision D2-094). This is what makes a retry safe.
- `amount` is the **bill amount only**. PayLink's own fee is never sent.

```json
200  { "status": "PAID", "reference": "PL-1001", "electroRef": "EC-000001", "amount": "350.00" }
422  { "status": "REFUSED", "reference": "PL-1001", "errorCode": "AMOUNT_MISMATCH", "message": "..." }
400  { "errorCode": "INVALID_REQUEST", "message": "..." }
```

| What happens | `pay` returns |
|---|---|
| 200 `PAID` with an `electroRef` | `PAID`, `billerReference` = the ElectroCo reference |
| 404 `REFUSED`, code `METER_NOT_FOUND` | `REFUSED` / `INVALID_ACCOUNT` |
| 422 `REFUSED`, code `AMOUNT_MISMATCH` | `REFUSED` / `AMOUNT_NOT_ACCEPTED` |
| 422 `REFUSED`, code `BILL_ALREADY_PAID` | `REFUSED` / `BILL_ALREADY_PAID` |
| 422 `REFUSED`, any other or missing code | `REFUSED` / `REJECTED_BY_BILLER` |
| any other 4xx (for example 400) | `REFUSED` / `REJECTED_BY_BILLER`: ElectroCo looked at the request and did not accept it |
| connection refused or host not found: the request never left | `REFUSED` / `BILLER_UNAVAILABLE`: nothing was paid, so the hold can be released |
| read timeout, reset connection, 5xx, redirect, or a 200 or 422 body that cannot be read | `TIMEOUT`: the outcome is **unknown**, the money stays held until a re-query or the settlement file decides (hard case 2) |

The refusal message is always one of PayLink's own fixed texts. ElectroCo's codes
and messages never leave the adapter.

## 3. Payment status

`GET /v1/payments/{reference}`

```json
200  same body as the payment answer: PAID or REFUSED
404  { "errorCode": "PAYMENT_NOT_FOUND", "message": "..." }
```

| ElectroCo answers | `queryStatus` returns |
|---|---|
| 200 `PAID` | `PAID` |
| 200 `REFUSED` | `REFUSED`, with the same mapping as above |
| 404 `PAYMENT_NOT_FOUND` | `NOT_FOUND`: ElectroCo never received this reference |
| anything else, or no answer | `TIMEOUT`: the status could not be learned, so the payment stays as it was |

A request that timed out may still have been processed. A later `queryStatus` finds
it (`PAID` or `REFUSED`), which is how an UNKNOWN payment is resolved.

## 4. What the adapter refuses to send

These are bugs in PayLink, not biller outcomes, so the adapter **throws** a
`DomainValidationError` and sends nothing:

| Code | When |
|---|---|
| `BILLER_INPUT_MISSING` | no `meterNumber` in the inputs |
| `BILLER_CURRENCY_NOT_SUPPORTED` | the amount is not in EGP |
| `BILLER_AMOUNT_PRECISION` | the amount has more than 2 decimals (rounding would silently change what the customer pays) |

## 5. Configuration

| Variable | Default | |
|---|---|---|
| `ELECTROCO_BASE_URL` | `http://localhost:4001` | Docker Compose sets `http://mock-billers:4001` |
| `ELECTROCO_TIMEOUT_MS` | `10000` | 1 to 120 000 |

A wrong value stops the application at startup.
