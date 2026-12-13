# Settlement reconciliation runs

The Reconciliation module schedules a run every day at 01:00 in `TZ_BUSINESS`
(`Africa/Cairo` by default). It requests reconciliation for the previous
calendar date in that timezone. This matches the business-date selection used
by settlement-file ingestion.

The scheduler publishes the version 1 `reconciliation.run` event to the
durable `reconciliation.run` queue. Scheduled events use a date-stable message
ID so duplicate publications from concurrent API replicas are deduplicated.
Malformed or exhausted messages are routed to `reconciliation.run.dlq`.

The consumer generates the existing read-only reconciliation report. A
payment is sent to Payments only when it is `UNKNOWN` and the ingested
settlement file reports it as `MISSING_AT_BILLER`. The outcome is submitted as
`FAILED`, reason `RECONCILED_NOT_FOUND`, source `RECONCILIATION`; the existing
`BillerOutcomeHandler` performs the payment and wallet lifecycle writes.
Missing settlement files do not produce payment outcomes. No reconciliation
report endpoint or matcher directly modifies payment or ledger state.

An administrator may request a specific business date with
`POST /v1/admin/reconciliation/run` and a JSON body containing `businessDate`
in `YYYY-MM-DD` form. The route requires the Admin role and returns
`202 Accepted` after the event is published. Triggering a run does not wait for
the worker to finish.
