import type { Clock } from '@repo/shared-kernel';
import { and, eq } from 'drizzle-orm';

import type { AuditTransactionFactory } from '../../audit/index.js';
import type {
  Database,
  DatabaseExecutor,
} from '../../../database/index.js';
import type {
  PaymentCreationTransactionContext,
  PaymentCreationTransactionPort,
  PendingIdempotencyResponseInput,
} from '../application/payment-creation.port.js';
import { DrizzlePaymentRepository } from './drizzle-payment.repository.js';
import { idempotencyKeys } from './idempotency-key.schema.js';

/**
 * Opens the single database transaction shared by payment creation, payment
 * history, the wallet hold, ledger entries and the hold audit. The work
 * callback only returns after the commit succeeds.
 */
export class DrizzlePaymentCreationTransaction
  implements PaymentCreationTransactionPort
{
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly auditFactory?: AuditTransactionFactory,
  ) {}

  run<T>(
    work: (tx: PaymentCreationTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        transaction: tx,
        payments: new DrizzlePaymentRepository(tx, this.clock),
        idempotency: {
          savePendingResponse: (input: PendingIdempotencyResponseInput) =>
            this.savePendingResponse(tx, input),
        },
        ...(this.auditFactory
          ? { audit: this.auditFactory.forTransaction(tx) }
          : {}),
      }),
    );
  }

  private async savePendingResponse(
    tx: DatabaseExecutor,
    input: PendingIdempotencyResponseInput,
  ): Promise<void> {
    const updated = await tx
      .update(idempotencyKeys)
      .set({
        responseStatus: input.response.status,
        responseBody: input.response.body,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(idempotencyKeys.userId, input.userId),
          eq(idempotencyKeys.key, input.key),
          eq(idempotencyKeys.requestHash, input.requestHash),
          eq(idempotencyKeys.state, 'IN_PROGRESS'),
        ),
      )
      .returning({ id: idempotencyKeys.id });

    if (updated.length === 0) {
      throw new Error(
        `Unable to bind the provisional response to idempotency key "${input.key}".`,
      );
    }
  }
}
