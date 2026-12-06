import { randomUUID } from 'node:crypto';
import { InvalidMoneyAmountError, Money } from '@repo/shared-kernel';
import {
  DomainValidationError,
  EntityNotFoundError,
  ForbiddenDomainError,
} from '../../../common/errors/domain.error.js';
import type {
  AccountsWalletPort,
  PaymentLimitReservation,
  PasswordHasherPort,
  RegistrationInput,
  RegisteredAccount,
  TransactionLimits,
  VerificationResult,
  VerificationStatus,
} from './accounts-wallet.port.js';

export interface RegisterAccountInput {
  readonly fullName: string;
  readonly email: string;
  readonly phone: string;
  readonly uniqueIdentifier: string;
  readonly password: string;
}

export class AccountsWalletService {
  constructor(
    private readonly repository: AccountsWalletPort,
    private readonly passwordHasher: PasswordHasherPort,
  ) {}

  async register(input: RegisterAccountInput): Promise<RegisteredAccount> {
    const passwordHash = await this.passwordHasher.hash(input.password);
    const registration: RegistrationInput = {
      id: randomUUID(),
      name: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      uniqueIdentifier: input.uniqueIdentifier.trim(),
      passwordHash,
    };

    return this.repository.register(registration);
  }

  async upgradeVerification(
    targetUserId: string,
    actorUserId: string,
  ): Promise<VerificationResult> {
    if (targetUserId === actorUserId) {
      throw new ForbiddenDomainError(
        'Administrators cannot upgrade their own verification status.',
        'SELF_VERIFICATION_UPGRADE_FORBIDDEN',
      );
    }

    const result = await this.repository.upgradeVerification(
      targetUserId,
      actorUserId,
    );

    if (!result) {
      throw new EntityNotFoundError('User not found.', 'USER_NOT_FOUND', {
        userId: targetUserId,
      });
    }

    return result;
  }

  getTransactionLimits(): Promise<TransactionLimits | null> {
    return this.repository.getTransactionLimits();
  }

  setTransactionLimits(
    limits: TransactionLimits,
    actorUserId: string,
  ): Promise<TransactionLimits> {
    validateTierLimits('BASIC', limits.basic);
    validateTierLimits('VERIFIED', limits.verified);
    return this.repository.setTransactionLimits(limits, actorUserId);
  }

  reservePaymentLimit(input: {
    readonly userId: string;
    readonly reference: string;
    readonly amount: string;
  }): Promise<PaymentLimitReservation> {
    if (input.reference.trim().length === 0) {
      throw new DomainValidationError(
        'A payment reference is required.',
        'PAYMENT_REFERENCE_REQUIRED',
      );
    }

    return this.repository.reservePaymentLimit({
      ...input,
      reference: input.reference.trim(),
      amount: positiveMoney(input.amount, 'payment amount').toFixed(2),
    });
  }

  updatePaymentStatus(
    reference: string,
    status: Parameters<AccountsWalletPort['updatePaymentStatus']>[1],
  ): Promise<void> {
    return this.repository.updatePaymentStatus(reference, status);
  }
}

function validateTierLimits(
  tier: VerificationStatus,
  limits: TransactionLimits['basic'],
): void {
  positiveMoney(limits.maxTransactionAmount, `${tier} max transaction amount`);
  positiveMoney(limits.maxDailyAmount, `${tier} max daily amount`);

  if (
    !Number.isSafeInteger(limits.maxDailyCount) ||
    limits.maxDailyCount <= 0
  ) {
    throw new DomainValidationError(
      `${tier} max daily transaction count must be a positive integer.`,
      'INVALID_TRANSACTION_LIMIT',
      { tier, field: 'maxDailyCount' },
    );
  }
}

function positiveMoney(value: string, field: string): Money {
  let amount: Money;
  try {
    amount = new Money(value, 'EGP');
  } catch (error) {
    if (!(error instanceof InvalidMoneyAmountError)) {
      throw error;
    }
    throw new DomainValidationError(
      `${field} must be a valid decimal string.`,
      'INVALID_TRANSACTION_LIMIT',
      { field },
    );
  }

  const fixed = amount.toFixed(2);
  const integerDigits =
    fixed.replace(/^-/, '').split('.')[0]?.replace(/^0+/, '').length ?? 0;
  if (
    amount.isNegative() ||
    amount.isZero() ||
    !amount.equals(amount.round(2)) ||
    integerDigits > 17
  ) {
    throw new DomainValidationError(
      `${field} must be positive and fit NUMERIC(19,2).`,
      'INVALID_TRANSACTION_LIMIT',
      { field },
    );
  }

  return amount;
}
