import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';
import type { AuditTransactionFactory } from '../../../audit/index.js';
import { AUDIT_TRANSACTION_FACTORY } from '../../../audit/index.js';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../../common/errors/domain.error.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../../database/index.js';
import type {
  CreateLedgerTransactionInput,
  LedgerEntryView,
  LedgerTransactionView,
  WalletLedgerPort,
  WalletView,
} from '../application/wallet-ledger.port.js';
import type { WalletBalances, WalletHoldPort } from '../application/wallet-hold.port.js';
import type { HoldFundsInput, HoldView } from '../domain/index.js';
import { assertHoldReplayAmount } from '../domain/index.js';
import type {
  WalletProvisioningPort,
  WalletProvisioningTransaction,
} from '../application/wallet-provisioning.port.js';
import {
  ledgerEntries,
  ledgerTransactions,
  walletHolds,
  wallets,
} from '../../infrastructure/wallet-ledger.schema.js';

@Injectable()
export class DrizzleWalletLedgerRepository
  implements WalletLedgerPort, WalletProvisioningPort, WalletHoldPort
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY) private readonly auditFactory?: AuditTransactionFactory,
  ) {}

  /**
   * Creates the account's wallet. The caller must already have inserted the
   * `accounts.account` row: the cross-schema foreign key enforces it, and the
   * accounts module owns the surrounding transaction.
   */
  async createWalletForAccount(
    accountId: string,
    transaction?: WalletProvisioningTransaction,
  ): Promise<WalletView> {
    const executor = this.executor(transaction);

    try {
      const [created] = await executor
        .insert(wallets)
        .values({ accountId })
        .onConflictDoNothing({ target: wallets.accountId })
        .returning();

      const [wallet] =
        created === undefined
          ? await executor
              .select()
              .from(wallets)
              .where(eq(wallets.accountId, accountId))
          : [created];

      if (!wallet) {
        throw new EntityNotFoundError(
          `Wallet for account "${accountId}" could not be loaded.`,
          'WALLET_NOT_FOUND',
        );
      }

      return toWalletView(wallet);
    } catch (error) {
      throw mapWalletWriteError(error);
    }
  }

  async createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView> {
    try {
      return await this.db.transaction(async (tx) => {
        await this.lockWallets(tx, input.entries.map((entry) => entry.walletId));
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
              bucket: entry.bucket ?? 'AVAILABLE',
              entryType: entry.entryType ?? 'ADJUSTMENT',
              holdId: entry.holdId,
              paymentId: entry.paymentId,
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
      .where(sql`${ledgerEntries.walletId} = ${walletId} AND ${ledgerEntries.bucket} = 'AVAILABLE'`);

    return result?.balance ?? '0.00';
  }

  async getWalletBalances(walletId: string): Promise<WalletBalances> {
    const [result] = await this.db
      .select({
        available: sql<string>`coalesce(sum(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'AVAILABLE'), 0)::numeric(19, 2)`,
        held: sql<string>`coalesce(sum(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'HELD'), 0)::numeric(19, 2)`,
        total: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)::numeric(19, 2)`,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.walletId, walletId));
    return result ?? { available: '0.00', held: '0.00', total: '0.00' };
  }

  async holdFunds(input: HoldFundsInput): Promise<HoldView> {
    if (!this.auditFactory) throw new Error('Audit transaction factory is not configured.');
    try {
      return await this.db.transaction(async (tx) => {
        await this.lockWallets(tx, [input.walletId]);

        const [existing] = await tx.select().from(walletHolds).where(eq(walletHolds.paymentId, input.paymentId));
        if (existing) {
          assertHoldReplayAmount(existing.amount, input.amount);
          if (existing.walletId !== input.walletId) {
            throw new ConflictDomainError('This payment is already held by another wallet.', 'HOLD_WALLET_MISMATCH');
          }
          return toHoldView(existing);
        }

        const [balance] = await tx.select({
          insufficient: sql<boolean>`coalesce(sum(${ledgerEntries.amount}), 0) < ${input.amount}::numeric`,
        }).from(ledgerEntries).where(sql`${ledgerEntries.walletId} = ${input.walletId} AND ${ledgerEntries.bucket} = 'AVAILABLE'`);
        if (balance?.insufficient ?? true) {
          throw new DomainValidationError('The wallet has insufficient available funds.', 'INSUFFICIENT_FUNDS');
        }

        const [hold] = await tx.insert(walletHolds).values({
          walletId: input.walletId,
          paymentId: input.paymentId,
          amount: input.amount,
        }).onConflictDoNothing({ target: walletHolds.paymentId }).returning();

        if (!hold) {
          const [raced] = await tx.select().from(walletHolds).where(eq(walletHolds.paymentId, input.paymentId));
          if (!raced) throw new Error('Conflicting hold could not be loaded.');
          assertHoldReplayAmount(raced.amount, input.amount);
          if (raced.walletId !== input.walletId) throw new ConflictDomainError('This payment is already held by another wallet.', 'HOLD_WALLET_MISMATCH');
          return toHoldView(raced);
        }

        const [transaction] = await tx.insert(ledgerTransactions).values({
          reference: `hold:${input.paymentId}`,
          description: 'Hold funds for payment',
        }).returning();
        if (!transaction) throw new Error('Hold ledger transaction was not created.');
        await tx.insert(ledgerEntries).values([
          { ledgerTransactionId: transaction.id, walletId: input.walletId, amount: `-${input.amount}`, bucket: 'AVAILABLE', entryType: 'HOLD', holdId: hold.id, paymentId: input.paymentId },
          { ledgerTransactionId: transaction.id, walletId: input.walletId, amount: input.amount, bucket: 'HELD', entryType: 'HOLD', holdId: hold.id, paymentId: input.paymentId },
        ]);
        await this.auditFactory!.forTransaction(tx).record({
          action: 'wallet.hold.succeeded', entityType: 'hold', entityId: hold.id,
          actorId: input.actorId,
          details: { paymentId: input.paymentId, walletId: input.walletId, amount: input.amount },
        });
        return toHoldView(hold);
      });
    } catch (error) {
      throw mapLedgerWriteError(error);
    }
  }

  private async lockWallets(executor: DatabaseExecutor, ids: readonly string[]): Promise<void> {
    const distinct = [...new Set(ids)].sort();
    if (distinct.length === 0) return;
    const rows = await executor.select({ id: wallets.id }).from(wallets)
      .where(inArray(wallets.id, distinct)).orderBy(wallets.id).for('update');
    if (rows.length !== distinct.length) {
      throw new EntityNotFoundError('A wallet does not exist.', 'WALLET_NOT_FOUND');
    }
  }

  private executor(
    transaction?: WalletProvisioningTransaction,
  ): DatabaseExecutor {
    return (transaction as DatabaseExecutor | undefined) ?? this.db;
  }
}

function toHoldView(hold: typeof walletHolds.$inferSelect): HoldView {
  return { ...hold, status: hold.status as HoldView['status'] };
}

function toWalletView(wallet: typeof wallets.$inferSelect): WalletView {
  return {
    id: wallet.id,
    accountId: wallet.accountId,
    walletType: wallet.walletType as WalletView['walletType'],
    currency: wallet.currency,
    createdAt: wallet.createdAt,
  };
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

function mapWalletWriteError(error: unknown): unknown {
  const postgresError = findPostgresError(error);
  if (!postgresError) {
    return error;
  }

  if (
    postgresError.code === '23505' &&
    postgresError.constraint === 'wallets_account_id_uq'
  ) {
    return new ConflictDomainError(
      'This account already has a wallet.',
      'WALLET_ALREADY_EXISTS',
    );
  }

  if (
    postgresError.code === '23503' &&
    postgresError.constraint === 'wallets_account_id_fkey'
  ) {
    return new EntityNotFoundError(
      'The account does not exist.',
      'ACCOUNT_NOT_FOUND',
    );
  }

  return error;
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
