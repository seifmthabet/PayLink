import type { Db } from './connection.js';
import type { Bill, Payment, PaymentStatus } from '../core/types.js';
import { billerReference } from '../core/ids.js';
import type { BillerCode } from '../core/biller-code.js';

export function getBill(
  db: Db,
  biller: string,
  accountRef: string,
): Bill | undefined {
  return db
    .prepare('SELECT * FROM bills WHERE biller = ? AND account_ref = ?')
    .get(biller, accountRef) as Bill | undefined;
}

export function getPayment(
  db: Db,
  biller: string,
  reference: string,
): Payment | undefined {
  return db
    .prepare('SELECT * FROM payments WHERE biller = ? AND reference = ?')
    .get(biller, reference) as Payment | undefined;
}

export function insertPayment(
  db: Db,
  input: {
    biller: BillerCode;
    reference: string;
    accountRef: string;
    amountPiasters: number;
    status: PaymentStatus;
    errorCode?: string | null;
    requestHash: string;
    apiVersion?: string;
    now: string;
    businessDate?: string | null;
  },
): Payment {
  const completed = input.status === 'PENDING' ? null : input.now;
  const result = db
    .prepare(
      `INSERT INTO payments
       (biller, reference, account_ref, amount_piasters, status, error_code,
        request_hash, api_version, created_at, completed_at, business_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.biller,
      input.reference,
      input.accountRef,
      input.amountPiasters,
      input.status,
      input.errorCode ?? null,
      input.requestHash,
      input.apiVersion ?? null,
      input.now,
      completed,
      completed === null ? null : (input.businessDate ?? null),
    );

  const id = Number(result.lastInsertRowid);
  const externalRef = billerReference(input.biller, id);
  db.prepare('UPDATE payments SET biller_reference = ? WHERE id = ?').run(
    externalRef,
    id,
  );

  return db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as Payment;
}

export function finishPayment(
  db: Db,
  paymentId: number,
  status: 'PAID' | 'REFUSED' | 'FAILED',
  errorCode: string | null,
  now: string,
  businessDate: string,
): void {
  db.prepare(
    `UPDATE payments
     SET status = ?, error_code = ?, completed_at = ?, business_date = ?
     WHERE id = ?`,
  ).run(status, errorCode, now, businessDate, paymentId);
}
