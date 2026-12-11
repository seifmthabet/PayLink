import { DomainValidationError } from '../../../common/errors/domain.error.js';

export interface AccountPaymentBlockSnapshot {
  readonly id: string;
  readonly accountId: string;
  readonly startedAt: Date;
  readonly blockedUntil: Date;
}

export class AccountPaymentBlock {
  private constructor(private readonly props: AccountPaymentBlockSnapshot) {}

  static create(
    props: AccountPaymentBlockSnapshot,
  ): AccountPaymentBlock {
    if (!props.accountId.trim()) {
      throw new DomainValidationError(
        'Account id is required.',
        'FRAUD_ACCOUNT_REQUIRED',
      );
    }
    if (props.blockedUntil <= props.startedAt) {
      throw new DomainValidationError(
        'Payment block end must be after it starts.',
        'FRAUD_INVALID_BLOCK_INTERVAL',
      );
    }
    return new AccountPaymentBlock({ ...props });
  }

  isActiveAt(currentTime: Date): boolean {
    return currentTime < this.props.blockedUntil;
  }

  get snapshot(): AccountPaymentBlockSnapshot {
    return {
      ...this.props,
      startedAt: new Date(this.props.startedAt),
      blockedUntil: new Date(this.props.blockedUntil),
    };
  }
}
