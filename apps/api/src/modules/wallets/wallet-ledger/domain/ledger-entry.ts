import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import { LedgerAmount } from './ledger-amount.js';

export interface LedgerEntryInput {
  readonly walletId: string;
  /** Positive amounts are credits; negative amounts are debits. */
  readonly amount: string;
  readonly bucket?: 'AVAILABLE' | 'HELD';
  readonly entryType?: 'TOPUP' | 'HOLD' | 'HOLD_RELEASE' | 'CHARGE' | 'FEE_INCOME' | 'COMMISSION' | 'REFUND' | 'ADJUSTMENT';
  readonly holdId?: string;
  readonly paymentId?: string;
}

/**
 * One side of a ledger transaction: a wallet and an exact, non-zero amount.
 */
export class LedgerEntry {
  private constructor(
    readonly walletId: string,
    readonly amount: LedgerAmount,
    readonly bucket?: LedgerEntryInput['bucket'],
    readonly entryType?: LedgerEntryInput['entryType'],
    readonly holdId?: string,
    readonly paymentId?: string,
  ) {}

  static create(input: LedgerEntryInput): LedgerEntry {
    const walletId = input.walletId.trim();

    if (walletId.length === 0) {
      throw new DomainValidationError(
        'A ledger entry must reference a wallet.',
        'LEDGER_ENTRY_WALLET_ID_REQUIRED',
      );
    }

    return new LedgerEntry(
      walletId,
      LedgerAmount.parse(input.amount),
      input.bucket,
      input.entryType,
      input.holdId,
      input.paymentId,
    );
  }

  toInput(): LedgerEntryInput {
    return {
      walletId: this.walletId,
      amount: this.amount.toFixed(),
      ...(this.bucket ? { bucket: this.bucket } : {}),
      ...(this.entryType ? { entryType: this.entryType } : {}),
      ...(this.holdId ? { holdId: this.holdId } : {}),
      ...(this.paymentId ? { paymentId: this.paymentId } : {}),
    };
  }
}
