# ElectroCo v1 mock: API contract

The mock lives in `apps/mock-billers` and listens on port **4001** (`MOCK_ELECTROCO_PORT`). It answers the questions of the decisions log D2-083 (ElectroCo v1 contract), D2-097 to D2-099 (control, state, unknown reference) and D2-101 (settlement format). The real adapter (P2-30) is written against this contract, and the v2 change (P2-38) adds a second API beside it.

**Rules**

- REST and JSON. Amounts are **decimal strings in EGP** with at most 2 decimals (`"200.00"`), never JSON numbers.
- State is in memory. `POST /__control/reset` forgets all payments and restarts the receipt numbers.
- Every route below is slowed or failed by `/__control` (`delayMs`, `SERVER_ERROR`, `DROP_CONNECTION`). Any other `failWith` code makes `POST /v1/payments` refuse with that code.
- Known meters: `12345678` (200.00), `87654321` (350.75), `11112222` (89.50), `55550000` (1500.00). Any other meter is unknown.

## `GET /v1/bills/:meterNumber`

Bill inquiry by meter number.

```json
// 200
{
  "meterNumber": "12345678",
  "customerName": "Ahmed Hassan",
  "billRef": "EB-12345678-2026-12",
  "amountDue": "200.00",
  "currency": "EGP",
  "dueDate": "2026-12-31"
}
```

```json
// 404 (unknown meter)
{ "error": "METER_NOT_FOUND", "message": "No meter 00000000" }
```

## `POST /v1/payments`

```json
// request
{ "reference": "PL-1001", "meterNumber": "12345678", "amount": "200.00" }
```

| Result | HTTP | Body |
|---|---|---|
| Paid | 200 | `{ "status": "PAID", "reference": "PL-1001", "receiptNo": "EC-000001", "amount": "200.00" }` |
| Refused | 422 | `{ "status": "REFUSED", "reference": "PL-1001", "errorCode": "AMOUNT_EXCEEDS_BILL", "message": "..." }` |
| Invalid request | 400 | `{ "error": "INVALID_REQUEST", "details": ["..."] }` |

- **Refusal codes:** `METER_NOT_FOUND` (unknown meter), `AMOUNT_EXCEEDS_BILL` (amount above the bill, even by 0.01), or the code set in `failWith`. A smaller amount than the bill is accepted. The adapter maps these to canonical reasons (`INVALID_ACCOUNT`, `AMOUNT_NOT_ACCEPTED`, `REJECTED_BY_BILLER`).
- **Deduplication:** the biller remembers every `reference` it has processed, paid or refused. Sending the same reference again returns the **first outcome unchanged**, pays nothing twice and uses no new receipt number, even if the request body or the mock's settings changed in between (decision D2-094).
- **Slow payments (hard case 2):** the payment is still processed after `delayMs`, even if the caller gave up, so a later status query finds it.

## `GET /v1/payments/:reference`

```json
// 200, paid
{ "status": "PAID", "reference": "PL-1001", "receiptNo": "EC-000001", "amount": "200.00" }
```

```json
// 200, refused
{ "status": "REFUSED", "reference": "PL-1002", "errorCode": "METER_NOT_FOUND", "message": "No meter 00000000" }
```

```json
// 404, a reference the biller never received (D2-099)
{ "error": "PAYMENT_NOT_FOUND", "message": "No payment with reference PL-9999" }
```

## `GET /settlement`

CSV (`text/csv`) of the payments ElectroCo received **and confirmed**, in arrival order. Refused payments are not listed. The columns are the same for every mock biller (D2-101): `reference` is PayLink's payment reference and `billerReference` is the receipt number, so reconciliation can match a row by either.

```csv
reference,billerReference,amount,status,paidAt
PL-1001,EC-000001,200.00,PAID,2026-12-09T10:00:00.000Z
PL-1002,EC-000002,350.75,PAID,2026-12-09T10:00:05.120Z
```

## Control examples

```powershell
# the biller refuses every new payment with its own code
Invoke-RestMethod -Method Post http://localhost:4001/__control -ContentType 'application/json' -Body '{"failWith":"PAYMENT_REJECTED"}'

# no answer within the 10 s timeout (hard case 2)
Invoke-RestMethod -Method Post http://localhost:4001/__control -ContentType 'application/json' -Body '{"delayMs":12000}'

# back to normal and forget all payments
Invoke-RestMethod -Method Post http://localhost:4001/__control/reset
```
