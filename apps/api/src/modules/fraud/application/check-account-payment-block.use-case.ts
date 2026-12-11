import type { Clock } from '@repo/shared-kernel';

import type { AccountPaymentBlockSnapshot } from '../domain/account-payment-block.js';
import type { FraudRepositoryPort } from './fraud.port.js';

export class CheckAccountPaymentBlockUseCase {
  constructor(
    private readonly repository: FraudRepositoryPort,
    private readonly clock: Clock,
  ) {}

  execute(accountId: string): Promise<AccountPaymentBlockSnapshot | null> {
    return this.repository.findActiveBlock(accountId, this.clock.now());
  }
}
