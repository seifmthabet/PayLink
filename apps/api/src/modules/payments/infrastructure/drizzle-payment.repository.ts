import type { PaymentStatus } from '@repo/contracts';
import { Money, type Clock } from '@repo/shared-kernel';
import { and, eq } from 'drizzle-orm';

import type { DatabaseExecutor } from '../../../database/index.js';
import type { PaymentOutcomeRepository } from '../application/biller-outcome.port.js';
import { Payment, type PaymentSnapshot } from '../domain/payment.js';
import type { PaymentHistoryEntry } from '../domain/payment-history-entry.js';
import type { PaymentTrigger } from '../domain/payment-trigger.js';
import {
  paymentHistory,
  payments,
  type PaymentHistoryRow,
  type PaymentRow,
} from './payment.schema.js';

/**
 * Drizzle persistence for the payment aggregate.
 *
 * `findByIdForUpdate` must run inside a transaction: it takes the payment row
 * lock before the handler touches a wallet or hold row. `save` then updates
 * only when both the version and the status still match the locked snapshot.
 */
export class DrizzlePaymentRepository implements PaymentOutcomeRepository {
  constructor(
    private readonly db: DatabaseExecutor,
    private readonly clock: Clock,
  ) {}

  async create(payment: Payment): Promise<void> {
    await this.db.insert(payments).values(toPaymentRow(payment));
    await this.insertHistory(payment.id, payment.history);
  }

  async findById(id: string): Promise<Payment | null> {
    const [row] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.id, id))
      .limit(1);

    return row ? this.rehydrate(row) : null;
  }

  async findByIdForUpdate(id: string): Promise<Payment | null> {
    const [row] = await this.db
      .select()
      .from(payments)
      .where(eq(payments.id, id))
      .limit(1)
      .for('update');

    return row ? this.rehydrate(row) : null;
  }

  async save(
    payment: Payment,
    expected: { readonly version: number; readonly status: PaymentStatus },
  ): Promise<boolean> {
    const [updated] = await this.db
      .update(payments)
      .set({
        status: payment.status,
        version: payment.version,
        failureReason: payment.failureReason,
        failureCode: payment.failureCode,
        billerFailureCode: payment.billerFailureCode,
        billerReference: payment.billerReference ?? null,
        updatedAt: payment.updatedAt,
      })
      .where(
        and(
          eq(payments.id, payment.id),
          eq(payments.version, expected.version),
          eq(payments.status, expected.status),
        ),
      )
      .returning({ id: payments.id });

    if (!updated) {
      return false;
    }

    await this.insertHistory(payment.id, payment.history);
    return true;
  }

  private async rehydrate(row: PaymentRow): Promise<Payment> {
    const history = await this.db
      .select()
      .from(paymentHistory)
      .where(eq(paymentHistory.paymentId, row.id))
      .orderBy(paymentHistory.paymentVersion);

    return Payment.rehydrate(toSnapshot(row, history), this.clock);
  }

  private async insertHistory(
    paymentId: string,
    history: readonly PaymentHistoryEntry[],
  ): Promise<void> {
    if (history.length === 0) {
      return;
    }

    await this.db
      .insert(paymentHistory)
      .values(
        history.map((entry) => ({
          paymentId,
          paymentVersion: entry.version,
          fromStatus: entry.fromStatus,
          toStatus: entry.toStatus,
          triggerEvent: entry.trigger,
          note: entry.note ?? null,
          actorId: entry.actorId ?? null,
          metadata: entry.metadata ?? {},
          occurredAt: entry.occurredAt,
        })),
      )
      .onConflictDoNothing();
  }
}

function toPaymentRow(payment: Payment): PaymentRow {
  return {
    id: payment.id,
    reference: payment.reference,
    customerId: payment.customerId,
    payingAccountId: payment.payingAccountId,
    payingWalletId: payment.payingWalletId ?? null,
    billerId: payment.billerId,
    serviceId: payment.serviceId ?? null,
    agentId: payment.agentId ?? null,
    agentWalletId: payment.agentWalletId ?? null,
    billAccountRef: payment.billAccountRef ?? null,
    billerReference: payment.billerReference ?? null,
    amount: payment.amount.toFixed(2),
    fee: payment.fee.toFixed(2),
    commission: payment.commission.toFixed(2),
    total: payment.total.toFixed(2),
    status: payment.status,
    failureReason: payment.failureReason,
    failureCode: payment.failureCode,
    billerFailureCode: payment.billerFailureCode,
    version: payment.version,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function toSnapshot(
  row: PaymentRow,
  history: readonly PaymentHistoryRow[],
): PaymentSnapshot {
  return {
    id: row.id,
    reference: row.reference,
    customerId: row.customerId,
    payingAccountId: row.payingAccountId,
    ...(row.payingWalletId === null
      ? {}
      : { payingWalletId: row.payingWalletId }),
    billerId: row.billerId,
    ...(row.serviceId === null ? {} : { serviceId: row.serviceId }),
    amount: new Money(row.amount, 'EGP'),
    fee: new Money(row.fee, 'EGP'),
    commission: new Money(row.commission, 'EGP'),
    total: new Money(row.total, 'EGP'),
    ...(row.agentId === null ? {} : { agentId: row.agentId }),
    ...(row.agentWalletId === null
      ? {}
      : { agentWalletId: row.agentWalletId }),
    ...(row.billAccountRef === null
      ? {}
      : { billAccountRef: row.billAccountRef }),
    ...(row.billerReference === null
      ? {}
      : { billerReference: row.billerReference }),
    status: row.status as PaymentStatus,
    version: row.version,
    failureReason: row.failureReason,
    failureCode: row.failureCode as PaymentSnapshot['failureCode'],
    billerFailureCode: row.billerFailureCode,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    history: history.map(
      (entry): PaymentHistoryEntry => ({
        paymentId: entry.paymentId,
        fromStatus: entry.fromStatus as PaymentStatus,
        toStatus: entry.toStatus as PaymentStatus,
        trigger: entry.triggerEvent as PaymentTrigger,
        ...(entry.note === null ? {} : { note: entry.note }),
        ...(entry.actorId === null ? {} : { actorId: entry.actorId }),
        ...(entry.metadata === null ||
        Object.keys(entry.metadata as Record<string, unknown>).length === 0
          ? {}
          : { metadata: entry.metadata as Record<string, unknown> }),
        version: entry.paymentVersion,
        occurredAt: entry.occurredAt,
      }),
    ),
  };
}
