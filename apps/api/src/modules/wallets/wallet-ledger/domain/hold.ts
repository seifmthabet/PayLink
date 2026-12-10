import { ConflictDomainError, DomainValidationError } from '../../../../common/errors/domain.error.js';
import { InvalidMoneyAmountError, Money } from '@repo/shared-kernel';
import { LedgerAmount } from './ledger-amount.js';

export type HoldStatus = 'ACTIVE' | 'CAPTURED' | 'RELEASED';

export type WalletActorType = 'USER' | 'ADMIN' | 'SYSTEM';

export function captureTransition(status: HoldStatus): 'APPLY' | 'REPLAY' {
  if (status === 'CAPTURED') return 'REPLAY';
  if (status === 'RELEASED') {
    throw new ConflictDomainError('A released hold cannot be captured.', 'HOLD_ALREADY_RELEASED');
  }
  return 'APPLY';
}

export function releaseTransition(status: HoldStatus): 'APPLY' | 'REPLAY' {
  if (status === 'RELEASED') return 'REPLAY';
  if (status === 'CAPTURED') {
    throw new ConflictDomainError('A captured hold cannot be released.', 'HOLD_ALREADY_CAPTURED');
  }
  return 'APPLY';
}

export interface HoldFundsInput {
  readonly paymentId: string;
  readonly walletId: string;
  readonly amount: string;
  readonly actorId: string;
  readonly actorType?: WalletActorType;
  readonly reason?: string;
  readonly correlationId?: string;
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

export interface CaptureHoldInput {
  readonly paymentId: string;
  readonly billAmount: string;
  readonly fee: string;
  readonly commission: string;
  readonly billerId: string;
  readonly agentWalletId?: string;
  readonly actorId: string;
  readonly actorType?: WalletActorType;
  readonly reason?: string;
  readonly correlationId?: string;
}

export interface ReleaseHoldInput {
  readonly paymentId: string;
  readonly actorId: string;
  readonly actorType?: WalletActorType;
  readonly reason?: string;
  readonly correlationId?: string;
}

export interface CaptureAmounts {
  readonly billAmount: string;
  readonly fee: string;
  readonly commission: string;
  readonly platformFee: string;
}

export function validateCaptureAmounts(
  input: Pick<CaptureHoldInput, 'billAmount' | 'fee' | 'commission'>,
  holdAmount: string,
): CaptureAmounts {
  const billAmount = parseCaptureMoney(input.billAmount, 'bill amount', false);
  const fee = parseCaptureMoney(input.fee, 'fee', true);
  const commission = parseCaptureMoney(input.commission, 'commission', true);
  const bill = new Money(billAmount, 'EGP');
  const feeMoney = new Money(fee, 'EGP');
  const commissionMoney = new Money(commission, 'EGP');

  if (commissionMoney.compare(feeMoney) > 0) {
    throw new DomainValidationError(
      'Commission cannot exceed the fee.',
      'HOLD_COMMISSION_EXCEEDS_FEE',
    );
  }

  if (!bill.add(feeMoney).equals(new Money(holdAmount, 'EGP'))) {
    throw new DomainValidationError(
      'Bill amount and fee must equal the held amount.',
      'HOLD_CAPTURE_AMOUNT_MISMATCH',
    );
  }

  return {
    billAmount,
    fee,
    commission,
    platformFee: feeMoney.subtract(commissionMoney).toFixed(2),
  };
}

function parseCaptureMoney(value: string, label: string, allowZero: boolean): string {
  let money: Money;
  try {
    money = new Money(value, 'EGP');
  } catch (error) {
    if (error instanceof InvalidMoneyAmountError) {
      throw new DomainValidationError(`The ${label} must be a valid decimal amount.`, 'INVALID_HOLD_CAPTURE_AMOUNT');
    }
    throw error;
  }
  const rounded = money.round(2);
  if (!money.equals(rounded)) {
    throw new DomainValidationError(`The ${label} cannot contain fractions of a minor unit.`, 'INVALID_HOLD_CAPTURE_PRECISION');
  }
  if (money.isNegative() || (!allowZero && money.isZero())) {
    throw new DomainValidationError(`The ${label} must be ${allowZero ? 'non-negative' : 'positive'}.`, 'INVALID_HOLD_CAPTURE_AMOUNT');
  }
  const fixed = rounded.toFixed(2);
  if (!rounded.isZero()) LedgerAmount.parse(fixed);
  return fixed;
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
