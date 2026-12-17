export const WALLET_LIMIT_USAGE_PORT = Symbol('WALLET_LIMIT_USAGE_PORT');

export interface WalletLimitUsageTransaction {
  readonly transaction: unknown;
}

export interface WalletLimitUsagePort {
  getActiveUsage(
    accountId: string,
    periodStart: Date,
    periodEnd: Date,
    transaction?: WalletLimitUsageTransaction,
  ): Promise<string>;
}
