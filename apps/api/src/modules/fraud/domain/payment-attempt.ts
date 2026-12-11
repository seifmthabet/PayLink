import { DomainValidationError } from '../../../common/errors/domain.error.js';

export interface PaymentAttemptSnapshot {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly attemptedAt: Date;
}

export class PaymentAttempt {
  private constructor(private readonly props: PaymentAttemptSnapshot) {}

  static create(props: PaymentAttemptSnapshot): PaymentAttempt {
    if (!props.accountId.trim()) {
      throw new DomainValidationError(
        'Account id is required.',
        'FRAUD_ACCOUNT_REQUIRED',
      );
    }
    if (!props.idempotencyKey.trim()) {
      throw new DomainValidationError(
        'Idempotency key is required.',
        'FRAUD_IDEMPOTENCY_KEY_REQUIRED',
      );
    }
    return new PaymentAttempt({
      ...props,
      accountId: props.accountId.trim(),
      idempotencyKey: props.idempotencyKey.trim(),
    });
  }

  get snapshot(): PaymentAttemptSnapshot {
    return {
      ...this.props,
      attemptedAt: new Date(this.props.attemptedAt),
    };
  }
}
