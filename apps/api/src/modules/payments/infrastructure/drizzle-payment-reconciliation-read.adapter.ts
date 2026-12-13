import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, inArray, lt, or } from 'drizzle-orm';
import type { PaymentStatus } from '@repo/contracts';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  PaymentReconciliationReadInput,
  PaymentReconciliationReadPort,
  ReconciliationPaymentView,
} from '../application/payment-query.port.js';
import { payments } from './payment.schema.js';

const BILLER_OUTCOME_STATUSES = [
  'COMPLETED',
  'FAILED',
  'REFUNDED',
] as const satisfies readonly PaymentStatus[];
const RECONCILIATION_STATUSES = [
  ...BILLER_OUTCOME_STATUSES,
  'UNKNOWN',
] as const satisfies readonly PaymentStatus[];

@Injectable()
export class DrizzlePaymentReconciliationReadAdapter implements PaymentReconciliationReadPort {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async listForReconciliation(
    input: PaymentReconciliationReadInput,
  ): Promise<ReconciliationPaymentView[]> {
    const conditions = [
      and(
        gte(payments.updatedAt, input.updatedAtFrom),
        lt(payments.updatedAt, input.updatedAtTo),
        inArray(payments.status, [...RECONCILIATION_STATUSES]),
      ),
    ];
    if (input.references.length > 0) {
      conditions.push(inArray(payments.reference, [...input.references]));
    }

    const rows = await this.db
      .select({
        id: payments.id,
        reference: payments.reference,
        amount: payments.amount,
        status: payments.status,
        updatedAt: payments.updatedAt,
      })
      .from(payments)
      .where(and(eq(payments.billerId, input.billerId), or(...conditions)));

    return rows.map((row) => ({
      ...row,
      status: row.status as PaymentStatus,
    }));
  }
}
