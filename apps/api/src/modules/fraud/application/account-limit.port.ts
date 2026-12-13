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

export interface FraudAccountLimitPort {
  reserve(input: ReserveAccountLimitInput): Promise<AccountLimitDecision>;
  finalize(input: FinalizeAccountLimitInput): Promise<void>;
  release(input: ReleaseAccountLimitInput): Promise<void>;
}
