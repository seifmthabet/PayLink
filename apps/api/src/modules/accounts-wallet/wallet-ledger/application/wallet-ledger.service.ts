import { InvalidMoneyAmountError, Money } from '@repo/shared-kernel';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type {
  CreateLedgerTransactionInput,
  WalletLedgerPort,
  WalletOwner,
} from './wallet-ledger.port.js';

const MAX_INTEGER_DIGITS = 17;

export class WalletLedgerService {
  constructor(private readonly ledger: WalletLedgerPort) {}

  createWalletForUser(owner: WalletOwner) {
    if (owner.id.trim().length === 0) {
      throw new DomainValidationError(
        'A wallet owner must have a non-empty user id.',
        'WALLET_OWNER_ID_REQUIRED',
      );
    }

    return this.ledger.createWalletForUser(owner);
  }

  createLedgerTransaction(input: CreateLedgerTransactionInput) {
    if (input.reference.trim().length === 0) {
      throw new DomainValidationError(
        'A ledger transaction reference is required.',
        'LEDGER_TRANSACTION_REFERENCE_REQUIRED',
      );
    }

    if (input.entries.length === 0) {
      throw new DomainValidationError(
        'A ledger transaction must contain at least one entry.',
        'LEDGER_TRANSACTION_ENTRIES_REQUIRED',
      );
    }

    const entries = input.entries.map((entry) => ({
      ...entry,
      amount: normalizeAmount(entry.amount),
    }));

    return this.ledger.createLedgerTransaction({ ...input, entries });
  }

  getWalletBalance(walletId: string): Promise<string> {
    if (walletId.trim().length === 0) {
      throw new DomainValidationError(
        'A wallet id is required to calculate its balance.',
        'WALLET_ID_REQUIRED',
      );
    }

    return this.ledger.getWalletBalance(walletId);
  }
}

function normalizeAmount(amount: string): string {
  let exact: Money;

  try {
    exact = new Money(amount, 'EGP');
  } catch (error) {
    if (!(error instanceof InvalidMoneyAmountError)) {
      throw error;
    }

    throw new DomainValidationError(
      'Ledger entry amounts must be valid decimal strings.',
      'INVALID_LEDGER_ENTRY_AMOUNT',
    );
  }

  const quantized = exact.round(2);
  if (!exact.equals(quantized)) {
    throw new DomainValidationError(
      'Ledger entry amounts cannot contain fractions of a minor unit.',
      'INVALID_LEDGER_ENTRY_PRECISION',
    );
  }

  const normalized = quantized.toFixed(2);
  const integerPart = normalized.replace(/^-/, '').split('.')[0] ?? '';
  if (integerPart.replace(/^0+/, '').length > MAX_INTEGER_DIGITS) {
    throw new DomainValidationError(
      'Ledger entry amounts must fit NUMERIC(19,2).',
      'LEDGER_ENTRY_AMOUNT_OUT_OF_RANGE',
    );
  }

  if (quantized.isZero()) {
    throw new DomainValidationError(
      'Ledger entry amounts must not be zero.',
      'LEDGER_ENTRY_AMOUNT_MUST_BE_NONZERO',
    );
  }

  return normalized;
}
