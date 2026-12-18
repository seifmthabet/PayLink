import { Inject, Injectable } from '@nestjs/common';
import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';

import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  PaymentAccessScope,
  PaymentCoreView,
  PaymentHistoryView,
  PaymentListItemView,
  PaymentListPage,
  PaymentListQuery,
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

  async list(
    query: PaymentListQuery,
    scope: PaymentAccessScope,
  ): Promise<PaymentListPage> {
    const predicates = scopePredicates(scope);
    if (query.status !== undefined) {
      predicates.push(eq(payments.status, query.status));
    }
    const where = and(...predicates);

    return this.db.transaction(
      async (tx) => {
        const [countRow] = await tx
          .select({ id: count() })
          .from(payments)
          .where(where);
        const totalItems = Number(countRow?.id ?? 0);

        const rows = await tx
          .select({
            id: payments.id,
            reference: payments.reference,
            status: payments.status,
            agentId: payments.agentId,
            amount: payments.amount,
            fee: payments.fee,
            commission: payments.commission,
            total: payments.total,
            failureReason: payments.failureReason,
            failureCode: payments.failureCode,
            createdAt: payments.createdAt,
            updatedAt: payments.updatedAt,
            billerCode: sql<string | null>`(
              SELECT b.code
              FROM catalog.billers b
              WHERE b.id::text = "payments"."payment"."biller_id"
              LIMIT 1
            )`,
            serviceCode: sql<string | null>`(
              SELECT s.code
              FROM catalog.biller_services s
              WHERE s.id::text = "payments"."payment"."service_id"::text
              LIMIT 1
            )`,
            currency: sql<string | null>`(
              SELECT w.currency
              FROM wallet.ledger_entries le
              INNER JOIN wallet.ledger_transactions lt
                ON lt.id = le.ledger_transaction_id
              INNER JOIN wallet.wallets w
                ON w.id = le.wallet_id
              WHERE lt.reference IN (
                'hold:' || "payments"."payment"."id"::text,
                'capture:' || "payments"."payment"."id"::text,
                'release:' || "payments"."payment"."id"::text
              )
              ORDER BY le.created_at ASC
              LIMIT 1
            )`,
          })
          .from(payments)
          .where(where)
          .orderBy(desc(payments.createdAt), desc(payments.id))
          .limit(query.limit)
          .offset((query.page - 1) * query.limit);

        const items = rows.map(
          (row): PaymentListItemView => ({
            id: row.id,
            reference: row.reference,
            status: row.status as PaymentStatus,
            agentId: row.agentId,
            amount: row.amount,
            fee: row.fee,
            commission: row.commission,
            total: row.total,
            currency: row.currency,
            failureReason: row.failureReason,
            failureCode: row.failureCode as PaymentFailureCode | null,
            billerCode: row.billerCode,
            serviceCode: row.serviceCode,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
          }),
        );

        return {
          items,
          page: query.page,
          limit: query.limit,
          totalItems,
          totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / query.limit),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async findByReference(
    reference: string,
    scope: PaymentAccessScope,
  ): Promise<PaymentCoreView | null> {
    return this.db.transaction(
      async (tx) => {
        const predicates = [
          eq(payments.reference, reference),
          ...scopePredicates(scope),
        ];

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

function scopePredicates(scope: PaymentAccessScope) {
  if (scope.role === 'customer') {
    return [eq(payments.customerId, scope.accountId)];
  }
  if (scope.role === 'agent') {
    return [eq(payments.agentId, scope.agentId)];
  }
  return [];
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
