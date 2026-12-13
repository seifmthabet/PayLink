export const PAYMENT_LIMIT_USAGE_PORT = Symbol('PAYMENT_LIMIT_USAGE_PORT');

export interface PaymentLimitUsageTransaction {
  readonly transaction: unknown;
}

export interface PaymentLimitUsagePort {
  getCompletedUsage(
    accountId: string,
    periodStart: Date,
    periodEnd: Date,
    transaction?: PaymentLimitUsageTransaction,
  ): Promise<string>;
}
