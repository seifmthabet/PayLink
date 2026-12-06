import type { PaymentStatus } from '@repo/contracts';
import type { AuthenticatedUserResolver } from '../../../common/auth/auth.types.js';

export const ACCOUNTS_WALLET_PORT = Symbol('ACCOUNTS_WALLET_PORT');
export const PASSWORD_HASHER_PORT = Symbol('PASSWORD_HASHER_PORT');
export const verificationStatuses = ['BASIC', 'VERIFIED'] as const;
export type VerificationStatus = (typeof verificationStatuses)[number];

export interface RegistrationInput {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly uniqueIdentifier: string;
  readonly passwordHash: string;
}

export interface RegisteredAccount {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly phone: string;
  readonly role: 'customer';
  readonly verificationStatus: 'BASIC';
  readonly walletId: string;
  readonly createdAt: Date;
}

export interface VerificationResult {
  readonly userId: string;
  readonly verificationStatus: VerificationStatus;
}

export interface TransactionLimits {
  readonly basic: {
    readonly maxTransactionAmount: string;
    readonly maxDailyAmount: string;
    readonly maxDailyCount: number;
  };
  readonly verified: {
    readonly maxTransactionAmount: string;
    readonly maxDailyAmount: string;
    readonly maxDailyCount: number;
  };
}

export interface PaymentLimitReservation {
  readonly id: string;
  readonly userId: string;
  readonly reference: string;
  readonly amount: string;
  readonly status: PaymentStatus;
  readonly createdAt: Date;
}

export interface AccountAuditEvent {
  readonly action: string;
  readonly actorUserId: string | null;
  readonly targetUserId: string | null;
  readonly previousState?: Record<string, unknown> | null;
  readonly newState?: Record<string, unknown> | null;
  readonly metadata?: Record<string, unknown>;
}

export interface PasswordHasherPort {
  hash(password: string): Promise<string>;
}

export interface AccountsWalletPort extends AuthenticatedUserResolver {
  register(input: RegistrationInput): Promise<RegisteredAccount>;
  upgradeVerification(
    targetUserId: string,
    actorUserId: string,
  ): Promise<VerificationResult | null>;
  getTransactionLimits(): Promise<TransactionLimits | null>;
  setTransactionLimits(
    limits: TransactionLimits,
    actorUserId: string,
  ): Promise<TransactionLimits>;
  reservePaymentLimit(input: {
    readonly userId: string;
    readonly reference: string;
    readonly amount: string;
  }): Promise<PaymentLimitReservation>;
  updatePaymentStatus(reference: string, status: PaymentStatus): Promise<void>;
}
