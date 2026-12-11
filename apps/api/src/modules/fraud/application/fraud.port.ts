import type { AccountPaymentBlockSnapshot } from '../domain/account-payment-block.js';

export const FRAUD_REPOSITORY = Symbol('FRAUD_REPOSITORY');
export const FRAUD_PAYMENT_ELIGIBILITY_PORT = Symbol(
  'FRAUD_PAYMENT_ELIGIBILITY_PORT',
);

export interface EvaluatePaymentAttemptInput {
  readonly accountId: string;
  readonly idempotencyKey: string;
  readonly now: Date;
  readonly windowStart: Date;
  readonly blockedUntil: Date;
  readonly maximumAttempts: number;
}

export type FraudEvaluationResult =
  | {
      readonly allowed: true;
      readonly duplicate: boolean;
    }
  | {
      readonly allowed: false;
      readonly blockedUntil: Date;
    };

export interface FraudRepositoryPort {
  evaluate(input: EvaluatePaymentAttemptInput): Promise<FraudEvaluationResult>;
  findActiveBlock(
    accountId: string,
    now: Date,
  ): Promise<AccountPaymentBlockSnapshot | null>;
  createBlock(
    accountId: string,
    startedAt: Date,
    blockedUntil: Date,
  ): Promise<AccountPaymentBlockSnapshot>;
}

export interface FraudPaymentEligibilityPort {
  evaluatePaymentAttempt(
    accountId: string,
    idempotencyKey: string,
  ): Promise<void>;
  isAccountBlocked(accountId: string): Promise<AccountPaymentBlockSnapshot | null>;
}
