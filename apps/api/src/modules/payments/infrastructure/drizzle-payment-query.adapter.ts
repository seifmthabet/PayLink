import { Inject, Injectable } from '@nestjs/common';
import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';
import { and, asc, eq } from 'drizzle-orm';

import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  PaymentAccessScope,
  PaymentCoreView,
  PaymentHistoryView,
  PaymentQueryPort,
} from '../application/payment-query.port.js';
import { paymentHistory, payments } from './payment.schema.js';

/**
 * Reads a payment by its unique reference, scoped to the caller.
 *
 * The payment row and its history are read in one repeatable-read, read-only
 * snapshot so the returned `status` and the last history entry cannot disagree
 * because of a concurrent transition. Ledger entries and outbox rows are read
 * through their own modules afterwards and are documented as snapshot-at-read.
 */
@Injectable()
export class DrizzlePaymentQueryAdapter implements PaymentQueryPort {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async findByReference(
    reference: string,
    scope: PaymentAccessScope,
  ): Promise<PaymentCoreView | null> {
    return this.db.transaction(
      async (tx) => {
        const predicates = [eq(payments.reference, reference)];

        if (scope.role === 'customer') {
          predicates.push(eq(payments.customerId, scope.accountId));
        } else if (scope.role === 'agent') {
          predicates.push(eq(payments.agentId, scope.agentId));
        }

        const [row] = await tx
          .select()
          .from(payments)
          .where(and(...predicates))
          .limit(1);

        if (!row) {
          return null;
        }

        const history = await tx
          .select()
          .from(paymentHistory)
          .where(eq(paymentHistory.paymentId, row.id))
          .orderBy(asc(paymentHistory.paymentVersion));

        return toPaymentCoreView(row, history);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}

function toPaymentCoreView(
  row: typeof payments.$inferSelect,
  history: readonly (typeof paymentHistory.$inferSelect)[],
): PaymentCoreView {
  return {
    id: row.id,
    reference: row.reference,
    customerId: row.customerId,
    billerId: row.billerId,
    agentId: row.agentId,
    agentWalletId: row.agentWalletId,
    billAccountRef: row.billAccountRef,
    billerReference: row.billerReference,
    amount: row.amount,
    fee: row.fee,
    commission: row.commission,
    total: row.total,
    status: row.status as PaymentStatus,
    failureReason: row.failureReason,
    failureCode: row.failureCode as PaymentFailureCode | null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    history: [
      // The aggregate starts at INITIATED but only writes a row when the first
      // transition is applied; the creation timestamp is the honest origin.
      {
        id: null,
        fromStatus: null,
        toStatus: 'INITIATED',
        event: 'PAYMENT_CREATED',
        occurredAt: row.createdAt,
        note: null,
        actorId: null,
        metadata: {},
        persisted: false,
      },
      ...history.map((entry): PaymentHistoryView => ({
        id: entry.id,
        fromStatus: entry.fromStatus as PaymentStatus,
        toStatus: entry.toStatus as PaymentStatus,
        event: entry.triggerEvent,
        occurredAt: entry.occurredAt,
        note: entry.note,
        actorId: entry.actorId,
        metadata: (entry.metadata as Record<string, unknown> | null) ?? {},
        persisted: true,
      })),
    ],
  };
}
