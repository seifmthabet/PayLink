import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type { WalletActorType } from './hold.js';
import { LedgerAmount } from './ledger-amount.js';
import { LedgerEntry, type LedgerEntryInput } from './ledger-entry.js';

/** Matches `wallet.ledger_transactions.reference varchar(200)`. */
export const MAX_LEDGER_REFERENCE_LENGTH = 200;

export interface CreateLedgerTransactionInput {
  readonly reference: string;
  readonly description?: string;
  readonly entries: readonly LedgerEntryInput[];
  readonly actorId?: string | null;
  readonly actorType?: WalletActorType;
  readonly reason?: string | null;
  readonly correlationId?: string | null;
}

export interface NormalizedLedgerTransaction {
  readonly reference: string;
  readonly description?: string;
  readonly entries: readonly LedgerEntryInput[];
  readonly actorId?: string | null;
  readonly actorType?: WalletActorType;
  readonly reason?: string | null;
  readonly correlationId?: string | null;
}

/**
 * A balanced double-entry transaction.
 *
 * Invariants: a reference is required within the column limit, at least one
 * entry exists, every entry is valid, and the entries sum to exactly zero.
 * The database enforces the same rules with a deferred constraint trigger as
 * defence in depth.
 */
export class LedgerTransaction {
  private constructor(
    readonly reference: string,
    readonly description: string | undefined,
    readonly entries: readonly LedgerEntry[],
    readonly metadata: {
      readonly actorId?: string | null;
      readonly actorType?: WalletActorType;
      readonly reason?: string | null;
      readonly correlationId?: string | null;
    },
  ) {}

  static create(input: CreateLedgerTransactionInput): LedgerTransaction {
    const reference = input.reference.trim();

    if (reference.length === 0) {
      throw new DomainValidationError(
        'A ledger transaction reference is required.',
        'LEDGER_TRANSACTION_REFERENCE_REQUIRED',
      );
    }

    if (reference.length > MAX_LEDGER_REFERENCE_LENGTH) {
      throw new DomainValidationError(
        `A ledger transaction reference cannot exceed ${MAX_LEDGER_REFERENCE_LENGTH} characters.`,
        'LEDGER_TRANSACTION_REFERENCE_TOO_LONG',
      );
    }

    if (input.entries.length === 0) {
      throw new DomainValidationError(
        'A ledger transaction must contain at least one entry.',
        'LEDGER_TRANSACTION_ENTRIES_REQUIRED',
      );
    }

    const entries = input.entries.map((entry) => LedgerEntry.create(entry));
    const seenWalletBuckets = new Set<string>();
    for (const entry of entries) {
      const bucket = entry.bucket ?? 'AVAILABLE';
      const key = `${entry.walletId}:${bucket}`;
      if (seenWalletBuckets.has(key)) {
        throw new DomainValidationError(
          'A ledger transaction cannot contain multiple entries for the same wallet and bucket.',
          'LEDGER_SELF_TRANSFER_NOT_ALLOWED',
        );
      }
      seenWalletBuckets.add(key);
    }

    const total = entries.reduce(
      (sum, entry) => sum.add(entry.amount),
      LedgerAmount.zero(),
    );

    if (!total.isZero()) {
      throw new DomainValidationError(
        'Ledger entries must be non-empty and sum to zero.',
        'LEDGER_TRANSACTION_NOT_BALANCED',
      );
    }

    const description = input.description?.trim();

    return new LedgerTransaction(
      reference,
      description && description.length > 0 ? description : undefined,
      entries,
      {
        ...(input.actorId !== undefined ? { actorId: input.actorId } : {}),
        ...(input.actorType !== undefined ? { actorType: input.actorType } : {}),
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.correlationId !== undefined
          ? { correlationId: input.correlationId }
          : {}),
      },
    );
  }

  toInput(): NormalizedLedgerTransaction {
    return {
      reference: this.reference,
      ...(this.description ? { description: this.description } : {}),
      entries: this.entries.map((entry) => entry.toInput()),
      ...this.metadata,
    };
  }
}
