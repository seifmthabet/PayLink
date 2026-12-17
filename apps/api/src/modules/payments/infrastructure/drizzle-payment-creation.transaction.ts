import type { Clock } from '@repo/shared-kernel';

import type { Database } from '../../../database/index.js';
import type {
  PaymentCreationTransactionContext,
  PaymentCreationTransactionPort,
} from '../application/payment-creation.port.js';
import { DrizzlePaymentRepository } from './drizzle-payment.repository.js';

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
  ) {}

  run<T>(
    work: (tx: PaymentCreationTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((tx) =>
      work({
        transaction: tx,
        payments: new DrizzlePaymentRepository(tx, this.clock),
      }),
    );
  }
}
