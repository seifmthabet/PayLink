import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lt,
  sql,
} from 'drizzle-orm';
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
  AgentCashTopUpInput,
  CardTopUpInput,
  CreateLedgerTransactionInput,
  LedgerEntryView,
  LedgerTransactionView,
  PaymentLedgerEntryView,
  PaymentLedgerReadPort,
  PaymentLedgerScope,
  TopUpMethod,
  TopUpView,
  WalletBalancesView,
  WalletHistoryItemView,
  WalletHistoryPageView,
  WalletLedgerPort,
  WalletView,
} from '../application/wallet-ledger.port.js';
import type {
  WalletBalances,
  WalletHoldPort,
  WalletHoldTransaction,
} from '../application/wallet-hold.port.js';
import type {
  WalletLimitUsagePort,
  WalletLimitUsageTransaction,
} from '../application/wallet-limit-usage.port.js';
import type {
  CaptureHoldInput,
  HoldFundsInput,
  HoldView,
  ReleaseHoldInput,
} from '../domain/index.js';
import {
  assertHoldReplayAmount,
  captureTransition,
  LedgerTransaction,
  releaseTransition,
  validateCaptureAmounts,
} from '../domain/index.js';
import type {
  WalletProvisioningAuditContext,
  WalletProvisioningPort,
  WalletProvisioningTransaction,
} from '../application/wallet-provisioning.port.js';
import {
  ledgerEntries,
  ledgerTransactions,
  walletHolds,
  wallets,
} from '../../infrastructure/wallet-ledger.schema.js';
import { DrizzleSystemWalletRepository } from './drizzle-system-wallet.repository.js';

@Injectable()
export class DrizzleWalletLedgerRepository
  implements
    WalletLedgerPort,
    WalletProvisioningPort,
    WalletHoldPort,
    PaymentLedgerReadPort,
    WalletLimitUsagePort
{
  private readonly systemWallets = new DrizzleSystemWalletRepository();

  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditFactory?: AuditTransactionFactory,
  ) {}

  async getActiveUsage(
    accountId: string,
    periodStart: Date,
    periodEnd: Date,
    transaction?: WalletLimitUsageTransaction,
  ): Promise<string> {
    const db: DatabaseExecutor =
      (transaction?.transaction as DatabaseExecutor | undefined) ?? this.db;
    const [row] = await db
      .select({
        amount: sql<string>`coalesce(sum(${walletHolds.amount}), 0)::numeric(19, 2)`,
      })
      .from(walletHolds)
      .innerJoin(wallets, eq(walletHolds.walletId, wallets.id))
      .where(
        and(
          eq(wallets.accountId, accountId),
          eq(walletHolds.status, 'ACTIVE'),
          gte(walletHolds.createdAt, periodStart),
          lt(walletHolds.createdAt, periodEnd),
        ),
      );

    return row?.amount ?? '0.00';
  }

  /**
   * Creates the account's wallet. The caller must already have inserted the
   * `accounts.account` row: the cross-schema foreign key enforces it, and the
   * accounts module owns the surrounding transaction.
   *
   * When no outer transaction is passed, the repository opens one so the
   * wallet row and its `wallet.created` audit record commit or roll back
   * together.
   */
  async createWalletForAccount(
    accountId: string,
    transaction?: WalletProvisioningTransaction,
    auditContext?: WalletProvisioningAuditContext,
  ): Promise<WalletView> {
    const auditFactory = this.auditFactory;
    if (!auditFactory) {
      throw new Error('Audit transaction factory is not configured.');
    }

    const isAuditContextOnly =
      transaction !== undefined && !isDatabaseExecutor(transaction);
    const resolvedTx = isAuditContextOnly ? undefined : transaction;
    const resolvedAuditContext = isAuditContextOnly
      ? (transaction as WalletProvisioningAuditContext)
      : auditContext;

    try {
      return await this.runInTransaction(resolvedTx, async (tx) => {
        const [created] = await tx
          .insert(wallets)
          .values({ accountId })
          .onConflictDoNothing({ target: wallets.accountId })
          .returning();

        const [wallet] =
          created === undefined
            ? await tx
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

        if (created !== undefined) {
          const actorId = resolvedAuditContext?.actorId ?? null;
          await auditFactory.forTransaction(tx).record({
            action: 'wallet.created',
            entityType: 'wallet',
            entityId: created.id,
            actorId,
            actorType:
              resolvedAuditContext?.actorType ?? (actorId ? 'USER' : 'SYSTEM'),
            reason: resolvedAuditContext?.reason ?? null,
            correlationId: resolvedAuditContext?.correlationId ?? null,
            details: {
              accountId: created.accountId,
              walletType: created.walletType,
              currency: created.currency,
            },
          });
        }

        return toWalletView(wallet);
      });
    } catch (error) {
      throw mapWalletWriteError(error);
    }
  }

  async createLedgerTransaction(
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView> {
    const auditFactory = this.auditFactory;
    if (!auditFactory) {
      throw new Error('Audit transaction factory is not configured.');
    }

    try {
      return await this.db.transaction(async (tx) => {
        await this.lockWallets(
          tx,
          input.entries.map((entry) => entry.walletId),
        );
        const created = await this.insertLedgerTransaction(tx, input);
        const actorId = input.actorId ?? null;

        await auditFactory.forTransaction(tx).record({
          action: 'wallet.ledger_transaction.created',
          entityType: 'ledger_transaction',
          entityId: created.id,
          actorId,
          actorType: input.actorType ?? (actorId ? 'USER' : 'SYSTEM'),
          reason: input.reason ?? input.description ?? null,
          correlationId: input.correlationId ?? null,
          details: {
            reference: created.reference,
            description: created.description,
            entries: created.entries.map((entry) => ({
              walletId: entry.walletId,
              amount: entry.amount,
            })),
          },
        });

        return created;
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
      .where(
        sql`${ledgerEntries.walletId} = ${walletId} AND ${ledgerEntries.bucket} = 'AVAILABLE'`,
      );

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

  async getWalletByAccount(accountId: string): Promise<WalletView> {
    const [wallet] = await this.db
      .select()
      .from(wallets)
      .where(eq(wallets.accountId, accountId))
      .limit(1);
    if (!wallet) {
      throw new EntityNotFoundError('Wallet not found.', 'WALLET_NOT_FOUND', {
        accountId,
      });
    }
    return toWalletView(wallet);
  }

  async getWalletBalancesByAccount(
    accountId: string,
  ): Promise<WalletBalancesView> {
    const wallet = await this.getWalletByAccount(accountId);
    const [result] = await this.db
      .select({
        available: sql<string>`coalesce(sum(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'AVAILABLE'), 0)::numeric(19, 2)`,
        held: sql<string>`coalesce(sum(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'HELD'), 0)::numeric(19, 2)`,
        total: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)::numeric(19, 2)`,
        updatedAt: sql<Date>`coalesce(max(${ledgerEntries.createdAt}), ${wallet.createdAt})`,
      })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.walletId, wallet.id));

    return {
      available: result?.available ?? '0.00',
      held: result?.held ?? '0.00',
      total: result?.total ?? '0.00',
      currency: wallet.currency,
      updatedAt: result?.updatedAt ?? wallet.createdAt,
    };
  }

  async topUpWithAgentCash(input: AgentCashTopUpInput): Promise<TopUpView> {
    return this.executeTopUp({
      method: 'agent_cash',
      accountId: input.accountId,
      amount: input.amount,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      reference: `topup:agent:${input.actorId}:${input.accountId}:${input.idempotencyKey}`,
      clearingKey: 'cash-in:clearing',
      defaultDescription:
        input.reason?.trim() || 'Wallet top-up through PayLink agent',
      auditReason: input.reason?.trim() || 'Agent cash top-up',
    });
  }

  async topUpWithCard(input: CardTopUpInput): Promise<TopUpView> {
    return this.executeTopUp({
      method: 'card',
      accountId: input.accountId,
      amount: input.amount,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      reference: `topup:card:${input.accountId}:${input.idempotencyKey}`,
      clearingKey: 'card-in:clearing',
      defaultDescription:
        input.reason?.trim() || 'Simulated card wallet top-up',
      auditReason: input.reason?.trim() || 'Simulated card top-up',
      extraAuditDetails: {
        simulated: true,
        hasCardToken: Boolean(input.cardToken?.trim()),
      },
    });
  }

  private async executeTopUp(input: {
    method: TopUpMethod;
    accountId: string;
    amount: string;
    actorId: string;
    idempotencyKey: string;
    reference: string;
    clearingKey: string;
    defaultDescription: string;
    auditReason: string;
    extraAuditDetails?: Record<string, unknown>;
  }): Promise<TopUpView> {
    if (!this.auditFactory) {
      throw new Error('Audit transaction factory is not configured.');
    }

    try {
      return await this.db.transaction(async (tx) => {
        const [customerWallet] = await tx
          .select()
          .from(wallets)
          .where(eq(wallets.accountId, input.accountId))
          .limit(1);
        if (!customerWallet) {
          throw new EntityNotFoundError(
            'Customer wallet not found.',
            'WALLET_NOT_FOUND',
            { accountId: input.accountId },
          );
        }

        const clearing = await this.systemWallets.ensure(
          tx,
          'BILLER_CLEARING',
          input.clearingKey,
        );

        await this.lockWallets(tx, [customerWallet.id, clearing.id]);

        const [existing] = await tx
          .select()
          .from(ledgerTransactions)
          .where(eq(ledgerTransactions.reference, input.reference))
          .limit(1);

        if (existing) {
          const entries = await tx
            .select()
            .from(ledgerEntries)
            .where(eq(ledgerEntries.ledgerTransactionId, existing.id));
          const customerEntry = entries.find(
            (entry) =>
              entry.walletId === customerWallet.id &&
              entry.entryType === 'TOPUP',
          );
          if (!customerEntry || customerEntry.amount !== input.amount) {
            throw new ConflictDomainError(
              'The idempotency key was reused with a different top-up.',
              'TOPUP_IDEMPOTENCY_KEY_REUSED',
              { idempotencyKey: input.idempotencyKey },
            );
          }
          return {
            id: existing.id,
            reference: existing.reference,
            amount: input.amount,
            method: input.method,
            currency: 'EGP',
            status: 'completed',
            createdAt: existing.createdAt,
          };
        }

        const transactionInput = LedgerTransaction.create({
          reference: input.reference,
          description: input.defaultDescription,
          entries: [
            {
              walletId: clearing.id,
              amount: `-${input.amount}`,
              bucket: 'AVAILABLE',
              entryType: 'TOPUP',
            },
            {
              walletId: customerWallet.id,
              amount: input.amount,
              bucket: 'AVAILABLE',
              entryType: 'TOPUP',
            },
          ],
          actorId: input.actorId,
          actorType: 'USER',
          reason: input.auditReason,
          correlationId: input.reference,
        }).toInput();

        const created = await this.insertLedgerTransaction(
          tx,
          transactionInput,
        );
        await this.auditFactory!.forTransaction(tx).record({
          action: 'wallet.topup.succeeded',
          entityType: 'ledger_transaction',
          entityId: created.id,
          actorId: input.actorId,
          actorType: 'USER',
          reason: input.auditReason,
          correlationId: input.reference,
          details: {
            method: input.method,
            customerAccountId: input.accountId,
            walletId: customerWallet.id,
            clearingWalletId: clearing.id,
            amount: input.amount,
            currency: 'EGP',
            idempotencyKey: input.idempotencyKey,
            ...input.extraAuditDetails,
          },
        });

        return {
          id: created.id,
          reference: created.reference,
          amount: input.amount,
          method: input.method,
          currency: 'EGP',
          status: 'completed',
          createdAt: created.createdAt,
        };
      });
    } catch (error) {
      const postgresError = findPostgresError(error);
      if (
        postgresError?.code === '23505' &&
        postgresError.constraint === 'ledger_transactions_reference_uq'
      ) {
        const [existing] = await this.db
          .select()
          .from(ledgerTransactions)
          .where(eq(ledgerTransactions.reference, input.reference))
          .limit(1);
        if (existing) {
          const entries = await this.db
            .select()
            .from(ledgerEntries)
            .where(eq(ledgerEntries.ledgerTransactionId, existing.id));
          const customerEntry = entries.find(
            (entry) =>
              entry.entryType === 'TOPUP' && entry.amount === input.amount,
          );
          if (customerEntry) {
            return {
              id: existing.id,
              reference: existing.reference,
              amount: input.amount,
              method: input.method,
              currency: 'EGP',
              status: 'completed',
              createdAt: existing.createdAt,
            };
          }
          throw new ConflictDomainError(
            'The idempotency key was reused with a different top-up.',
            'TOPUP_IDEMPOTENCY_KEY_REUSED',
            { idempotencyKey: input.idempotencyKey },
          );
        }
      }
      throw mapLedgerWriteError(error);
    }
  }

  async listWalletHistory(
    accountId: string,
    page: number,
    limit: number,
  ): Promise<WalletHistoryPageView> {
    const predicates = [eq(wallets.accountId, accountId)];
    const base = this.db
      .select({ id: count() })
      .from(ledgerEntries)
      .innerJoin(
        ledgerTransactions,
        eq(ledgerEntries.ledgerTransactionId, ledgerTransactions.id),
      )
      .innerJoin(wallets, eq(ledgerEntries.walletId, wallets.id))
      .where(and(...predicates));
    const [countRow] = await base;
    const totalItems = Number(countRow?.id ?? 0);

    // Cross-schema read-only join for the payment reference and lifecycle
    // status. The payments module owns that schema; wallets keeps only this
    // raw projection so no cross-module Drizzle dependency is introduced.
    const result = await this.db.execute<HistoryRow>(sql`
      SELECT
        e.id::text AS id,
        e.ledger_transaction_id::text AS "transactionId",
        e.entry_type AS "entryType",
        e.amount::text AS amount,
        w.currency AS currency,
        t.reference AS reference,
        t.description AS description,
        e.created_at AS "createdAt",
        p.reference AS "paymentReference",
        p.status AS "paymentStatus"
      FROM wallet.ledger_entries e
      INNER JOIN wallet.ledger_transactions t
        ON t.id = e.ledger_transaction_id
      INNER JOIN wallet.wallets w
        ON w.id = e.wallet_id
      LEFT JOIN payments.payment p
        ON p.id = e.payment_id
      WHERE w.account_id = ${accountId}
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT ${limit}
      OFFSET ${(page - 1) * limit}
    `);

    const items = result.rows.map((row): WalletHistoryItemView => ({
      id: row.id,
      transactionId: row.transactionId,
      type: historyType(row.entryType),
      amount: row.amount.replace(/^-/, ''),
      currency: row.currency,
      direction: row.amount.startsWith('-') ? 'debit' : 'credit',
      reference: row.reference,
      description: row.description?.trim() || historyReason(row.entryType),
      paymentReference: row.paymentReference,
      paymentStatus: row.paymentStatus,
      entryType: row.entryType,
      createdAt: new Date(row.createdAt),
    }));

    return {
      items,
      page,
      limit,
      totalItems,
      totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / limit),
    };
  }

  async listPaymentEntries(
    paymentId: string,
    scope: PaymentLedgerScope,
  ): Promise<readonly PaymentLedgerEntryView[]> {
    const predicates = [eq(ledgerEntries.paymentId, paymentId)];

    if (scope.kind === 'account') {
      predicates.push(eq(wallets.accountId, scope.accountId));
    } else if (scope.kind === 'wallet') {
      predicates.push(eq(wallets.id, scope.walletId));
    }

    // One query for the whole payment history: the wallet and ledger
    // transaction rows are joined, never fetched per entry.
    const rows = await this.db
      .select({
        id: ledgerEntries.id,
        reference: ledgerTransactions.reference,
        walletId: wallets.id,
        accountId: wallets.accountId,
        systemKey: wallets.systemKey,
        walletType: wallets.walletType,
        entryType: ledgerEntries.entryType,
        bucket: ledgerEntries.bucket,
        amount: ledgerEntries.amount,
        currency: wallets.currency,
        description: ledgerTransactions.description,
        createdAt: ledgerEntries.createdAt,
      })
      .from(ledgerEntries)
      .innerJoin(
        ledgerTransactions,
        eq(ledgerEntries.ledgerTransactionId, ledgerTransactions.id),
      )
      .innerJoin(wallets, eq(ledgerEntries.walletId, wallets.id))
      .where(and(...predicates))
      .orderBy(asc(ledgerEntries.createdAt), asc(ledgerEntries.id));

    return rows.map((row): PaymentLedgerEntryView => ({
      id: row.id,
      reference: row.reference,
      walletId: row.walletId,
      accountId: row.accountId,
      systemKey: row.systemKey,
      walletType: row.walletType as WalletView['walletType'],
      entryType: row.entryType,
      bucket: row.bucket,
      amount: row.amount,
      direction: row.amount.startsWith('-') ? 'debit' : 'credit',
      currency: row.currency,
      description: row.description,
      createdAt: row.createdAt,
    }));
  }

  async holdFunds(
    input: HoldFundsInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView> {
    const auditFactory = this.auditFactory;
    if (!auditFactory)
      throw new Error('Audit transaction factory is not configured.');
    try {
      return await this.runInTransaction(options?.transaction, (tx) =>
        this.holdFundsInTransaction(tx, input, auditFactory),
      );
    } catch (error) {
      throw mapLedgerWriteError(error);
    }
  }

  private async holdFundsInTransaction(
    tx: DatabaseExecutor,
    input: HoldFundsInput,
    auditFactory: AuditTransactionFactory,
  ): Promise<HoldView> {
    await this.lockWallets(tx, [input.walletId]);

    const [existing] = await tx
      .select()
      .from(walletHolds)
      .where(eq(walletHolds.paymentId, input.paymentId));
    if (existing) {
      assertHoldReplayAmount(existing.amount, input.amount);
      if (existing.walletId !== input.walletId) {
        throw new ConflictDomainError(
          'This payment is already held by another wallet.',
          'HOLD_WALLET_MISMATCH',
        );
      }
      return toHoldView(existing);
    }

    const [balance] = await tx
      .select({
        insufficient: sql<boolean>`coalesce(sum(${ledgerEntries.amount}), 0) < ${input.amount}::numeric`,
      })
      .from(ledgerEntries)
      .where(
        sql`${ledgerEntries.walletId} = ${input.walletId} AND ${ledgerEntries.bucket} = 'AVAILABLE'`,
      );
    if (balance?.insufficient ?? true) {
      throw new DomainValidationError(
        'The wallet has insufficient available funds.',
        'INSUFFICIENT_FUNDS',
      );
    }

    const [hold] = await tx
      .insert(walletHolds)
      .values({
        walletId: input.walletId,
        paymentId: input.paymentId,
        amount: input.amount,
      })
      .onConflictDoNothing({ target: walletHolds.paymentId })
      .returning();

    if (!hold) {
      const [raced] = await tx
        .select()
        .from(walletHolds)
        .where(eq(walletHolds.paymentId, input.paymentId));
      if (!raced) throw new Error('Conflicting hold could not be loaded.');
      assertHoldReplayAmount(raced.amount, input.amount);
      if (raced.walletId !== input.walletId)
        throw new ConflictDomainError(
          'This payment is already held by another wallet.',
          'HOLD_WALLET_MISMATCH',
        );
      return toHoldView(raced);
    }

    const [transaction] = await tx
      .insert(ledgerTransactions)
      .values({
        reference: `hold:${input.paymentId}`,
        description: 'Hold funds for payment',
      })
      .returning();
    if (!transaction)
      throw new Error('Hold ledger transaction was not created.');
    await tx.insert(ledgerEntries).values([
      {
        ledgerTransactionId: transaction.id,
        walletId: input.walletId,
        amount: `-${input.amount}`,
        bucket: 'AVAILABLE',
        entryType: 'HOLD',
        holdId: hold.id,
        paymentId: input.paymentId,
      },
      {
        ledgerTransactionId: transaction.id,
        walletId: input.walletId,
        amount: input.amount,
        bucket: 'HELD',
        entryType: 'HOLD',
        holdId: hold.id,
        paymentId: input.paymentId,
      },
    ]);
    await auditFactory.forTransaction(tx).record({
      action: 'wallet.hold.succeeded',
      entityType: 'hold',
      entityId: hold.id,
      actorId: input.actorId,
      actorType:
        input.actorType ??
        (input.actorId.startsWith('system:') ? 'SYSTEM' : 'USER'),
      reason: input.reason?.trim() || null,
      correlationId: input.correlationId ?? input.paymentId,
      details: {
        paymentId: input.paymentId,
        walletId: input.walletId,
        amount: input.amount,
      },
    });
    return toHoldView(hold);
  }

  async captureHold(
    input: CaptureHoldInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView> {
    const auditFactory = this.auditFactory;
    if (!auditFactory)
      throw new Error('Audit transaction factory is not configured.');
    try {
      return await this.runInTransaction(options?.transaction, (tx) =>
        this.captureHoldInTransaction(tx, input, auditFactory),
      );
    } catch (error) {
      throw mapLedgerWriteError(error);
    }
  }

  async releaseHold(
    input: ReleaseHoldInput,
    options?: WalletHoldTransaction,
  ): Promise<HoldView> {
    const auditFactory = this.auditFactory;
    if (!auditFactory)
      throw new Error('Audit transaction factory is not configured.');
    try {
      return await this.runInTransaction(options?.transaction, (tx) =>
        this.releaseHoldInTransaction(tx, input, auditFactory),
      );
    } catch (error) {
      throw mapLedgerWriteError(error);
    }
  }

  private async captureHoldInTransaction(
    tx: DatabaseExecutor,
    input: CaptureHoldInput,
    auditFactory: AuditTransactionFactory,
  ): Promise<HoldView> {
    const [locator] = await tx
      .select()
      .from(walletHolds)
      .where(eq(walletHolds.paymentId, input.paymentId));
    if (!locator)
      throw new EntityNotFoundError(
        'The hold does not exist.',
        'HOLD_NOT_FOUND',
      );
    if (captureTransition(locator.status as HoldView['status']) === 'REPLAY')
      return toHoldView(locator);

    const amounts = validateCaptureAmounts(input, locator.amount);
    if (amounts.commission !== '0.00' && !input.agentWalletId?.trim()) {
      throw new EntityNotFoundError(
        'The agent wallet is required for a positive commission.',
        'AGENT_WALLET_NOT_FOUND',
      );
    }

    const biller = await this.systemWallets.ensure(
      tx,
      'BILLER_CLEARING',
      `biller:${input.billerId}`,
    );
    const platform =
      amounts.platformFee === '0.00'
        ? undefined
        : await this.systemWallets.ensure(tx, 'PLATFORM_FEE', 'platform:fee');
    const [agent] =
      amounts.commission === '0.00'
        ? []
        : await tx
            .select()
            .from(wallets)
            .where(eq(wallets.id, input.agentWalletId!));
    if (
      amounts.commission !== '0.00' &&
      (!agent || agent.walletType !== 'AGENT')
    ) {
      throw new EntityNotFoundError(
        'The agent wallet does not exist.',
        'AGENT_WALLET_NOT_FOUND',
      );
    }

    await this.lockWallets(tx, [
      locator.walletId,
      biller.id,
      ...(platform ? [platform.id] : []),
      ...(agent ? [agent.id] : []),
    ]);
    const [hold] = await tx
      .select()
      .from(walletHolds)
      .where(eq(walletHolds.paymentId, input.paymentId))
      .for('update');
    if (!hold)
      throw new EntityNotFoundError(
        'The hold does not exist.',
        'HOLD_NOT_FOUND',
      );
    if (captureTransition(hold.status as HoldView['status']) === 'REPLAY')
      return toHoldView(hold);

    const confirmedAmounts = validateCaptureAmounts(input, hold.amount);
    const entries = [
      {
        walletId: hold.walletId,
        amount: `-${hold.amount}`,
        bucket: 'HELD' as const,
        entryType: 'CHARGE' as const,
        holdId: hold.id,
        paymentId: hold.paymentId,
      },
      {
        walletId: biller.id,
        amount: confirmedAmounts.billAmount,
        bucket: 'AVAILABLE' as const,
        entryType: 'CHARGE' as const,
        holdId: hold.id,
        paymentId: hold.paymentId,
      },
      ...(confirmedAmounts.platformFee === '0.00' || !platform
        ? []
        : [
            {
              walletId: platform.id,
              amount: confirmedAmounts.platformFee,
              bucket: 'AVAILABLE' as const,
              entryType: 'FEE_INCOME' as const,
              holdId: hold.id,
              paymentId: hold.paymentId,
            },
          ]),
      ...(confirmedAmounts.commission === '0.00' || !agent
        ? []
        : [
            {
              walletId: agent.id,
              amount: confirmedAmounts.commission,
              bucket: 'AVAILABLE' as const,
              entryType: 'COMMISSION' as const,
              holdId: hold.id,
              paymentId: hold.paymentId,
            },
          ]),
    ];
    const captureTransaction = LedgerTransaction.create({
      reference: `capture:${input.paymentId}`,
      description: `Capture payment for biller ${input.billerId}`,
      entries,
    }).toInput();
    await this.insertLedgerTransaction(tx, captureTransaction);

    const now = new Date();
    const [updated] = await tx
      .update(walletHolds)
      .set({
        status: 'CAPTURED',
        capturedAt: now,
        updatedAt: now,
      })
      .where(
        sql`${walletHolds.id} = ${hold.id} AND ${walletHolds.status} = 'ACTIVE'`,
      )
      .returning();
    if (!updated)
      throw new ConflictDomainError(
        'The hold is no longer active.',
        'HOLD_NOT_ACTIVE',
      );
    await auditFactory.forTransaction(tx).record({
      action: 'wallet.hold.captured',
      entityType: 'hold',
      entityId: hold.id,
      actorId: input.actorId,
      actorType:
        input.actorType ??
        (input.actorId.startsWith('system:') ? 'SYSTEM' : 'USER'),
      reason: input.reason?.trim() || null,
      correlationId: input.correlationId ?? input.paymentId,
      details: {
        paymentId: input.paymentId,
        walletId: hold.walletId,
        billerId: input.billerId,
        billAmount: confirmedAmounts.billAmount,
        fee: confirmedAmounts.fee,
        commission: confirmedAmounts.commission,
        platformFee: confirmedAmounts.platformFee,
        agentWalletId: input.agentWalletId ?? null,
      },
    });
    return toHoldView(updated);
  }

  private async releaseHoldInTransaction(
    tx: DatabaseExecutor,
    input: ReleaseHoldInput,
    auditFactory: AuditTransactionFactory,
  ): Promise<HoldView> {
    const [locator] = await tx
      .select()
      .from(walletHolds)
      .where(eq(walletHolds.paymentId, input.paymentId));
    if (!locator)
      throw new EntityNotFoundError(
        'The hold does not exist.',
        'HOLD_NOT_FOUND',
      );
    if (releaseTransition(locator.status as HoldView['status']) === 'REPLAY')
      return toHoldView(locator);

    await this.lockWallets(tx, [locator.walletId]);
    const [hold] = await tx
      .select()
      .from(walletHolds)
      .where(eq(walletHolds.paymentId, input.paymentId))
      .for('update');
    if (!hold)
      throw new EntityNotFoundError(
        'The hold does not exist.',
        'HOLD_NOT_FOUND',
      );
    if (releaseTransition(hold.status as HoldView['status']) === 'REPLAY')
      return toHoldView(hold);

    const releaseTransaction = LedgerTransaction.create({
      reference: `release:${input.paymentId}`,
      description: input.reason?.trim() || 'Release held funds',
      entries: [
        {
          walletId: hold.walletId,
          amount: hold.amount,
          bucket: 'AVAILABLE',
          entryType: 'HOLD_RELEASE',
          holdId: hold.id,
          paymentId: hold.paymentId,
        },
        {
          walletId: hold.walletId,
          amount: `-${hold.amount}`,
          bucket: 'HELD',
          entryType: 'HOLD_RELEASE',
          holdId: hold.id,
          paymentId: hold.paymentId,
        },
      ],
    }).toInput();
    await this.insertLedgerTransaction(tx, releaseTransaction);
    const now = new Date();
    const [updated] = await tx
      .update(walletHolds)
      .set({
        status: 'RELEASED',
        releasedAt: now,
        updatedAt: now,
      })
      .where(
        sql`${walletHolds.id} = ${hold.id} AND ${walletHolds.status} = 'ACTIVE'`,
      )
      .returning();
    if (!updated)
      throw new ConflictDomainError(
        'The hold is no longer active.',
        'HOLD_NOT_ACTIVE',
      );
    await auditFactory.forTransaction(tx).record({
      action: 'wallet.hold.released',
      entityType: 'hold',
      entityId: hold.id,
      actorId: input.actorId,
      actorType:
        input.actorType ??
        (input.actorId.startsWith('system:') ? 'SYSTEM' : 'USER'),
      reason: input.reason?.trim() || null,
      correlationId: input.correlationId ?? input.paymentId,
      details: {
        paymentId: input.paymentId,
        walletId: hold.walletId,
        amount: hold.amount,
        reason: input.reason?.trim() || null,
      },
    });
    return toHoldView(updated);
  }

  private async insertLedgerTransaction(
    executor: DatabaseExecutor,
    input: CreateLedgerTransactionInput,
  ): Promise<LedgerTransactionView> {
    const [transaction] = await executor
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
    const insertedEntries = await executor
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
  }

  private async lockWallets(
    executor: DatabaseExecutor,
    ids: readonly string[],
  ): Promise<void> {
    const distinct = [...new Set(ids)].sort();
    if (distinct.length === 0) return;
    const rows = await executor
      .select({ id: wallets.id })
      .from(wallets)
      .where(inArray(wallets.id, distinct))
      .orderBy(wallets.id)
      .for('update');
    if (rows.length !== distinct.length) {
      throw new EntityNotFoundError(
        'A wallet does not exist.',
        'WALLET_NOT_FOUND',
      );
    }
  }

  private async runInTransaction<T>(
    transaction: unknown,
    work: (tx: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    if (transaction !== undefined) {
      return work(this.executor(transaction));
    }
    return this.db.transaction((tx) => work(tx));
  }

  private executor(
    transaction?: WalletProvisioningTransaction,
  ): DatabaseExecutor {
    return (transaction as DatabaseExecutor | undefined) ?? this.db;
  }
}

function isDatabaseExecutor(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { insert?: unknown }).insert === 'function' &&
    typeof (value as { select?: unknown }).select === 'function'
  );
}

function toHoldView(hold: typeof walletHolds.$inferSelect): HoldView {
  return { ...hold, status: hold.status as HoldView['status'] };
}

function toWalletView(wallet: typeof wallets.$inferSelect): WalletView {
  return {
    id: wallet.id,
    accountId: wallet.accountId,
    systemKey: wallet.systemKey,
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

interface HistoryRow {
  id: string;
  transactionId: string;
  entryType: string;
  amount: string;
  currency: string;
  reference: string;
  description: string | null;
  createdAt: Date | string;
  paymentReference: string | null;
  paymentStatus: string | null;
}

function historyType(entryType: string): WalletHistoryItemView['type'] {
  if (entryType === 'TOPUP') return 'top_up';
  if (entryType === 'HOLD' || entryType === 'CHARGE') return 'payment';
  if (entryType === 'REFUND' || entryType === 'HOLD_RELEASE') return 'refund';
  if (entryType === 'COMMISSION') return 'commission';
  // FEE_INCOME belongs to the platform wallet; never expose a `fee` type.
  return 'adjustment';
}

function historyReason(entryType: string): string {
  if (entryType === 'TOPUP') return 'Wallet top-up';
  if (entryType === 'HOLD') return 'Funds held for payment';
  if (entryType === 'HOLD_RELEASE') return 'Held funds released';
  if (entryType === 'CHARGE') return 'Payment charge';
  if (entryType === 'REFUND') return 'Payment refund';
  if (entryType === 'COMMISSION') return 'Agent commission';
  if (entryType === 'FEE_INCOME') return 'Platform fee';
  return 'Ledger adjustment';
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
