import type { HoldFundsInput, HoldView } from '../domain/index.js';

export type { HoldFundsInput, HoldView } from '../domain/index.js';

export const WALLET_HOLD_PORT = Symbol('WALLET_HOLD_PORT');

export interface WalletBalances {
  readonly available: string;
  readonly held: string;
  readonly total: string;
}

export interface WalletHoldPort {
  holdFunds(input: HoldFundsInput): Promise<HoldView>;
  getWalletBalances(walletId: string): Promise<WalletBalances>;
}
