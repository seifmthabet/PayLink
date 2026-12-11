import { createHash } from 'node:crypto';
import type { Db } from '../db/connection.js';
import { businessDate } from '../core/cairo-time.js';
import type { BillerCode } from '../core/biller-code.js';
import type { Payment } from '../core/types.js';
import { getBill, getPayment, insertPayment } from '../db/repositories.js';

export interface BillPaymentInput {
  biller: 'ELECTROCO' | 'AQUACO';
  reference: string;
  accountRef: string;
  amountPiasters: number;
  apiVersion?: 'v1' | 'v2';
  failWith?: string | null;
}

export interface BillPaymentResult {
  payment: Payment;
  conflict: boolean;
}

export class PaymentService {
  constructor(
    private readonly db: Db,
    private readonly now: () => Date,
    private readonly tzBusiness: string,
    private readonly billMode: 'consumable' | 'reusable',
  ) {}

  pay(input: BillPaymentInput): BillPaymentResult {
    const now = this.now().toISOString();
    const day = businessDate(new Date(now), this.tzBusiness);
    const requestHash = hashRequest(
      input.biller,
      input.accountRef,
      input.amountPiasters,
    );

    const pay = this.db.transaction((): BillPaymentResult => {
      const previous = getPayment(this.db, input.biller, input.reference);
      if (previous !== undefined) {
        return {
          payment: previous,
          conflict: previous.request_hash !== requestHash,
        };
      }

      const bill = getBill(this.db, input.biller, input.accountRef);
      let errorCode = input.failWith ?? null;
      if (errorCode === null) {
        if (bill === undefined) {
          errorCode =
            input.biller === 'ELECTROCO' ? 'METER_NOT_FOUND' : 'AQ-101';
        } else if (bill.status === 'SUSPENDED') {
          errorCode =
            input.biller === 'ELECTROCO' ? 'ACCOUNT_SUSPENDED' : 'AQ-106';
        } else if (bill.status === 'PAID' || bill.amount_due_piasters === 0) {
          errorCode =
            input.biller === 'ELECTROCO' ? 'BILL_ALREADY_PAID' : 'AQ-103';
        } else if (
          input.biller === 'ELECTROCO' &&
          input.amountPiasters !== bill.amount_due_piasters
        ) {
          errorCode = 'AMOUNT_MISMATCH';
        } else if (
          input.biller === 'AQUACO' &&
          input.amountPiasters > bill.amount_due_piasters
        ) {
          errorCode = 'AQ-102';
        }
      }

      const payment = insertPayment(this.db, {
        biller: input.biller as BillerCode,
        reference: input.reference,
        accountRef: input.accountRef,
        amountPiasters: input.amountPiasters,
        status: errorCode === null ? 'PAID' : 'REFUSED',
        errorCode,
        requestHash,
        apiVersion: input.apiVersion,
        now,
        businessDate: day,
      });

      if (
        errorCode === null &&
        bill !== undefined &&
        this.billMode === 'consumable'
      ) {
        if (input.biller === 'ELECTROCO') {
          this.db
            .prepare(`UPDATE bills SET status = 'PAID' WHERE id = ?`)
            .run(bill.id);
        } else {
          const outstanding = bill.amount_due_piasters - input.amountPiasters;
          this.db
            .prepare(
              `UPDATE bills SET amount_due_piasters = ?, status = ? WHERE id = ?`,
            )
            .run(outstanding, outstanding === 0 ? 'PAID' : 'OPEN', bill.id);
        }
      }

      return { payment, conflict: false };
    });

    return pay.immediate();
  }
}

export function hashRequest(
  biller: string,
  accountRef: string,
  amountPiasters: number,
): string {
  return createHash('sha256')
    .update(`${biller}|${accountRef}|${amountPiasters}`)
    .digest('hex');
}
