# AquaCo v1: wire contract

The PayLink AquaCo adapter communicates with the AquaCo mock using SOAP-style
XML at `POST /ws`. XML is built and parsed only inside the adapter. Other
modules use the canonical `BillerAdapter` types.

## Inquiry

Request: `GetBillRequest` with `AccountNumber`.

An AquaCo response with `ResultCode` `0` and a positive `OutstandingAmount`
returns `FOUND`; amount is represented internally as exact EGP `Money`.
`AQ-101` returns `NOT_FOUND`. Other codes, malformed XML, invalid amounts,
transport failures, or non-200 responses return `UNAVAILABLE`.

## Payment

Request: `PayBillRequest` with PayLink's `Reference`, `AccountNumber`, and
`Amount` as an EGP decimal string with two fractional digits. The reference is
sent on every attempt so AquaCo can deduplicate retries.

`ResultCode` `0` with an `AquaReceipt` returns `PAID`. Refusal codes map as:

| AquaCo code            | Canonical reason      |
| ---------------------- | --------------------- |
| `AQ-101`               | `INVALID_ACCOUNT`     |
| `AQ-102`               | `AMOUNT_NOT_ACCEPTED` |
| `AQ-103`               | `BILL_ALREADY_PAID`   |
| Any other refusal code | `REJECTED_BY_BILLER`  |

A payment amount above the outstanding bill is refused by AquaCo with `AQ-102`.
A connection refused before sending returns `BILLER_UNAVAILABLE`. A timeout,
5xx response, redirect, or unreadable response returns `TIMEOUT`, because
whether the payment was processed is unknown.

## Status

Request: `GetPaymentStatusRequest` with the original `Reference`.

`ResultCode` `0` with an `AquaReceipt` returns `PAID`; `AQ-110` returns
`NOT_FOUND`; a refusal code maps to the same canonical refusal as payment.
An ambiguous or unreadable response returns `TIMEOUT`.

## Configuration and latency

| Variable            | Default                 |                                                 |
| ------------------- | ----------------------- | ----------------------------------------------- |
| `AQUACO_BASE_URL`   | `http://localhost:4002` | Docker Compose uses `http://mock-billers:4002`. |
| `AQUACO_TIMEOUT_MS` | `10000`                 | Whole-response timeout, from 1 to 120 000 ms.   |

The default timeout accommodates AquaCo's 2–4 second response delay. The
adapter rejects XML responses containing document type or entity declarations
and never follows HTTP redirects.
