import type { Express } from 'express';
import type { ControlSettings } from '../../control/control-state.js';
import { formatAmount } from './amount.js';
import { parsePaymentRequest } from './payment-request.js';
import type { ElectroCoStore, PaymentRecord } from './store.js';

export const SETTLEMENT_HEADER = 'reference,billerReference,amount,status,paidAt';

/**
 * The ElectroCo v1 API (REST and JSON, amounts are decimal strings in EGP):
 *
 * - `GET  /v1/bills/:meterNumber`   200 the bill, 404 METER_NOT_FOUND
 * - `POST /v1/payments`             200 PAID, 422 REFUSED, 400 INVALID_REQUEST
 * - `GET  /v1/payments/:reference`  200 PAID or REFUSED, 404 PAYMENT_NOT_FOUND
 * - `GET  /settlement`              CSV of the payments received and confirmed
 *
 * Every route runs behind the shared behavior middleware, so `delayMs`,
 * `SERVER_ERROR` and `DROP_CONNECTION` from `/__control` apply to all of them.
 * Any other `failWith` code makes `POST /v1/payments` refuse with that code.
 */
export function registerElectrocoV1Routes(app: Express, store: ElectroCoStore): void {
  app.get('/v1/bills/:meterNumber', (req, res) => {
    const bill = store.findBill(req.params.meterNumber);

    if (bill === undefined) {
      res.status(404).json({
        error: 'METER_NOT_FOUND',
        message: `No meter ${req.params.meterNumber}`,
      });
      return;
    }

    res.json({
      meterNumber: bill.meterNumber,
      customerName: bill.customerName,
      billRef: bill.billRef,
      amountDue: formatAmount(bill.amountDue),
      currency: 'EGP',
      dueDate: bill.dueDate,
    });
  });

  app.post('/v1/payments', (req, res) => {
    const parsed = parsePaymentRequest(req.body);

    if (!parsed.ok) {
      res.status(400).json({ error: 'INVALID_REQUEST', details: parsed.errors });
      return;
    }

    const { failWith } = res.locals.control as ControlSettings;
    const record = store.receivePayment(parsed.value, failWith);

    res.status(record.status === 'PAID' ? 200 : 422).json(paymentBody(record));
  });

  app.get('/v1/payments/:reference', (req, res) => {
    const record = store.findPayment(req.params.reference);

    if (record === undefined) {
      res.status(404).json({
        error: 'PAYMENT_NOT_FOUND',
        message: `No payment with reference ${req.params.reference}`,
      });
      return;
    }

    res.json(paymentBody(record));
  });

  app.get('/settlement', (_req, res) => {
    res.type('text/csv').send(settlementCsv(store.paidPayments()));
  });
}

function paymentBody(record: PaymentRecord): Record<string, string> {
  if (record.status === 'PAID') {
    return {
      status: 'PAID',
      reference: record.reference,
      receiptNo: record.receiptNo,
      amount: formatAmount(record.amount),
    };
  }

  return {
    status: 'REFUSED',
    reference: record.reference,
    errorCode: record.errorCode,
    message: record.message,
  };
}

/**
 * Same columns for every mock biller (decision D2-101). `reference` is
 * PayLink's payment reference and `billerReference` is the biller's receipt
 * number, so reconciliation can match a row by either.
 */
function settlementCsv(payments: readonly PaymentRecord[]): string {
  const rows = payments.flatMap((payment) =>
    payment.status === 'PAID'
      ? [
          [
            payment.reference,
            payment.receiptNo,
            formatAmount(payment.amount),
            'PAID',
            payment.paidAt.toISOString(),
          ].join(','),
        ]
      : [],
  );

  return [SETTLEMENT_HEADER, ...rows].join('\n') + '\n';
}
