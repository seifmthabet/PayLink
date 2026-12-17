import type { AccountLimitDecision } from '../domain/account-limit.js';

export const FRAUD_ACCOUNT_LIMIT_PORT = Symbol('FRAUD_ACCOUNT_LIMIT_PORT');

export interface ReserveAccountLimitInput {
  readonly accountId: string;
  readonly paymentId: string;
  readonly amount: string;
  readonly transaction?: unknown;
}

export interface FraudAccountLimitPort {
  reserve(input: ReserveAccountLimitInput): Promise<AccountLimitDecision>;
}
