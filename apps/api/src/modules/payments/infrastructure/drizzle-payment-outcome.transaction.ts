import type { Clock } from '@repo/shared-kernel';

import type { AuditTransactionFactory } from '../../audit/index.js';
import type { OutboxWriter } from '../../outbox/index.js';
import type { Database } from '../../../database/index.js';
import type {
  PaymentOutcomeTransactionContext,
  PaymentOutcomeTransactionPort,
} from '../application/biller-outcome.port.js';
import { DrizzlePaymentRepository } from './drizzle-payment.repository.js';

/**
 * Opens the single database transaction shared by the payment row, wallet
 * capture/release, ledger entries, audit rows and the outbox event.
 */
export class DrizzlePaymentOutcomeTransaction
  implements PaymentOutcomeTransactionPort
{
  constructor(
    private readonly db: Database,
    private readonly auditFactory: AuditTransactionFactory,
    private readonly outbox: OutboxWriter,
    private readonly clock: Clock,
  ) {}

  run<T>(
    work: (tx: PaymentOutcomeTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        transaction: tx,
        payments: new DrizzlePaymentRepository(tx, this.clock),
        audit: this.auditFactory.forTransaction(tx),
        outbox: this.outbox,
      }),
    );
  }
}
