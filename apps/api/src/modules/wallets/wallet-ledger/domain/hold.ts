import { ConflictDomainError, DomainValidationError } from '../../../../common/errors/domain.error.js';
import { LedgerAmount } from './ledger-amount.js';

export type HoldStatus = 'ACTIVE' | 'CAPTURED' | 'RELEASED';

export interface HoldFundsInput {
  readonly paymentId: string;
  readonly walletId: string;
  readonly amount: string;
  readonly actorId: string;
}

export interface HoldView {
  readonly id: string;
  readonly walletId: string;
  readonly paymentId: string;
  readonly amount: string;
  readonly status: HoldStatus;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly capturedAt: Date | null;
  readonly releasedAt: Date | null;
}

export class HoldAmount {
  private constructor(readonly value: string) {}

  static parse(value: string): HoldAmount {
    const amount = LedgerAmount.parse(value);
    if (amount.toFixed().startsWith('-')) {
      throw new DomainValidationError('A hold amount must be positive.', 'HOLD_AMOUNT_MUST_BE_POSITIVE');
    }
    return new HoldAmount(amount.toFixed());
  }
}

export function assertHoldReplayAmount(existing: string, requested: string): void {
  if (existing !== requested) {
    throw new ConflictDomainError(
      'This payment already has a hold with a different amount.',
      'HOLD_AMOUNT_MISMATCH',
    );
  }
}
