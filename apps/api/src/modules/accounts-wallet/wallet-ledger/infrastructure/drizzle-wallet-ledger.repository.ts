import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../../common/errors/domain.error.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../../database/index.js';
import type {
  CreateLedgerTransactionInput,
  LedgerEntryView,
  LedgerTransactionView,
  WalletLedgerPort,
} from '../application/wallet-ledger.port.js';
import {
  ledgerEntries,
  ledgerTransactions,
} from '../../infrastructure/wallet-ledger.schema.js';

@Injectable()
export class DrizzleWalletLedgerRepository implements WalletLedgerPort {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView> {
    try {
      return await this.db.transaction(async (tx) => {
        const [transaction] = await tx
          .insert(ledgerTransactions)
          .values({
            reference: input.reference,
            description: input.description ?? null,
          })
          .returning();

        if (!transaction) {
          throw new EntityNotFoundError(
            'Ledger transaction insert returned no row.',
            'LEDGER_TRANSACTION_NOT_CREATED',
          );
        }

        const insertedEntries = await tx
          .insert(ledgerEntries)
          .values(
            input.entries.map((entry) => ({
              ledgerTransactionId: transaction.id,
              walletId: entry.walletId,
              amount: entry.amount,
            })),
          )
          .returning();

        return {
          id: transaction.id,
          reference: transaction.reference,
          description: transaction.description,
          createdAt: transaction.createdAt,
          entries: insertedEntries.map(toEntryView),
        };
      });
    } catch (error) {
      throw mapLedgerWriteError(error);
    }
  }

  async getWalletBalance(walletId: string): Promise<string> {
    const [result] = await this.db
      .select({
        balance: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)::numeric(19, 2)`,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.walletId, walletId));

    return result?.balance ?? '0.00';
  }
}

function toEntryView(
  entry: typeof ledgerEntries.$inferSelect,
): LedgerEntryView {
  return {
    id: entry.id,
    walletId: entry.walletId,
    amount: entry.amount,
    createdAt: entry.createdAt,
  };
}

function mapLedgerWriteError(error: unknown): unknown {
  const postgresError = findPostgresError(error);
  if (!postgresError) {
    return error;
  }

  if (
    postgresError.code === '23514' &&
    postgresError.constraint === 'ledger_transactions_zero_sum_ck'
  ) {
    return new DomainValidationError(
      'Ledger entries must be non-empty and sum to zero.',
      'LEDGER_TRANSACTION_NOT_BALANCED',
    );
  }

  if (
    postgresError.code === '23514' &&
    postgresError.constraint === 'ledger_entries_nonzero_amount_ck'
  ) {
    return new DomainValidationError(
      'Ledger entry amounts must not be zero.',
      'LEDGER_ENTRY_AMOUNT_MUST_BE_NONZERO',
    );
  }

  if (
    postgresError.code === '23505' &&
    postgresError.constraint === 'ledger_transactions_reference_uq'
  ) {
    return new ConflictDomainError(
      'A ledger transaction with this reference already exists.',
      'LEDGER_TRANSACTION_REFERENCE_CONFLICT',
    );
  }

  return error;
}

interface PostgresErrorInfo {
  readonly code?: string;
  readonly constraint?: string;
}

function findPostgresError(error: unknown): PostgresErrorInfo | undefined {
  let current: unknown = error;
  const visited = new Set<object>();

  while (current && typeof current === 'object' && !visited.has(current)) {
    visited.add(current);
    const candidate = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };

    if (typeof candidate.code === 'string') {
      return {
        code: candidate.code,
        ...(typeof candidate.constraint === 'string'
          ? { constraint: candidate.constraint }
          : {}),
      };
    }

    current = candidate.cause;
  }

  return undefined;
}
