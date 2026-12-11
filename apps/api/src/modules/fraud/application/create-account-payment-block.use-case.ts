import type { Clock } from '@repo/shared-kernel';

import type { AccountPaymentBlockSnapshot } from '../domain/account-payment-block.js';
import { AccountPaymentBlock } from '../domain/account-payment-block.js';
import { PaymentVelocityPolicy } from '../domain/velocity-policy.js';
import type { FraudRepositoryPort } from './fraud.port.js';

export class CreateAccountPaymentBlockUseCase {
  constructor(
    private readonly repository: FraudRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(accountId: string): Promise<AccountPaymentBlockSnapshot> {
    const now = this.clock.now();
    const policy = PaymentVelocityPolicy.create();
    const created = await this.repository.createBlock(
      accountId,
      now,
      policy.blockEnds(now),
    );
    return AccountPaymentBlock.create(created).snapshot;
  }
}
