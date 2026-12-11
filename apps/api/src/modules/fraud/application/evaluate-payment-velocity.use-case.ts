import type { Clock } from '@repo/shared-kernel';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import { PaymentAttempt } from '../domain/payment-attempt.js';
import { PaymentVelocityPolicy } from '../domain/velocity-policy.js';
import type {
  FraudPaymentEligibilityPort,
  FraudRepositoryPort,
} from './fraud.port.js';

export class EvaluatePaymentVelocityUseCase
  implements FraudPaymentEligibilityPort
{
  private readonly policy = PaymentVelocityPolicy.create();

  constructor(
    private readonly repository: FraudRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async isAccountBlocked(accountId: string) {
    const block = await this.repository.findActiveBlock(
      accountId,
      this.clock.now(),
    );
    return block;
  }

  async evaluatePaymentAttempt(
    accountId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const attempt = PaymentAttempt.create({
      accountId,
      idempotencyKey,
      attemptedAt: this.clock.now(),
    });
    const snapshot = attempt.snapshot;
    const now = snapshot.attemptedAt;

    const result = await this.repository.evaluate({
      accountId: snapshot.accountId,
      idempotencyKey: snapshot.idempotencyKey,
      now,
      windowStart: this.policy.windowStart(now),
      blockedUntil: this.policy.blockEnds(now),
      maximumAttempts: this.policy.maximumAttempts,
    });

    if (!result.allowed) {
      throw new ConflictDomainError(
        'This account is temporarily blocked from initiating payments.',
        'PAYMENT_ACCOUNT_TEMPORARILY_BLOCKED',
        { blockedUntil: result.blockedUntil.toISOString() },
      );
    }
  }
}
