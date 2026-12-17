import type {
  CaptureHoldInput,
  HoldFundsInput,
  HoldView,
  ReleaseHoldInput,
} from '../domain/index.js';

export type { HoldFundsInput, HoldView } from '../domain/index.js';
export type { CaptureHoldInput, ReleaseHoldInput } from '../domain/index.js';

export const WALLET_HOLD_PORT = Symbol('WALLET_HOLD_PORT');

export interface WalletBalances {
  readonly available: string;
  readonly held: string;
  readonly total: string;
}

/**
 * Opaque database transaction supplied by an outer unit of work. The wallet
 * adapter casts it to its own executor, so callers never import Drizzle.
 */
export interface WalletHoldTransaction {
  readonly transaction?: unknown;
}

export interface WalletHoldPort {
  holdFunds(
    input: HoldFundsInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView>;
  captureHold(
    input: CaptureHoldInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView>;
  releaseHold(
    input: ReleaseHoldInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView>;
  getWalletBalances(walletId: string): Promise<WalletBalances>;
}
