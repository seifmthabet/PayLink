import type { AccountLimitDecision } from '../domain/account-limit.js';

export const FRAUD_ACCOUNT_LIMIT_PORT = Symbol('FRAUD_ACCOUNT_LIMIT_PORT');

export interface ReserveAccountLimitInput {
  readonly accountId: string;
  readonly paymentId: string;
  readonly amount: string;
}

export interface FinalizeAccountLimitInput {
  readonly accountId: string;
  readonly paymentId: string;
  readonly amount: string;
}

export interface ReleaseAccountLimitInput {
  readonly accountId: string;
  readonly paymentId: string;
  readonly amount: string;
  readonly reason?: string;
}

export interface AccountLimitTransactionOptions {
  readonly transaction?: unknown;
  readonly ignoreMissing?: boolean;
}

export interface FraudAccountLimitPort {
  reserve(
    input: ReserveAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<AccountLimitDecision>;
  finalize(
    input: FinalizeAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void>;
  release(
    input: ReleaseAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void>;
}
