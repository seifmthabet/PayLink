import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Money } from '@repo/shared-kernel';

import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditTransactionFactory,
} from '../../audit/index.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type {
  AccountLimitDecision,
  AccountLimitType,
} from '../domain/account-limit.js';
import { evaluateAccountLimit } from '../domain/account-limit.js';
import type { AccountLimitRepositoryPort } from '../application/reserve-account-limit.use-case.js';
import { accountLimitAccounts } from './fraud.schema.js';
import {
  PAYMENT_LIMIT_USAGE_PORT,
  type PaymentLimitUsagePort,
  type PaymentLimitUsageTransaction,
} from '../../payments/index.js';
import {
  WALLET_LIMIT_USAGE_PORT,
  type WalletLimitUsagePort,
  type WalletLimitUsageTransaction,
} from '../../wallets/index.js';

@Injectable()
export class DrizzleAccountLimitRepository implements AccountLimitRepositoryPort {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditFactory: AuditTransactionFactory,
    @Inject(PAYMENT_LIMIT_USAGE_PORT)
    private readonly completedUsage: PaymentLimitUsagePort,
    @Inject(WALLET_LIMIT_USAGE_PORT)
    private readonly activeHoldUsage: WalletLimitUsagePort,
  ) {}

  async reserve(input: {
    readonly accountId: string;
    readonly paymentId: string;
    readonly requestedAmount: Money;
    readonly maximumAmount: Money;
    readonly accountType: AccountLimitType;
    readonly now: Date;
    readonly transaction?: unknown;
  }): Promise<AccountLimitDecision> {
    const work = async (
      tx: DatabaseExecutor,
    ): Promise<AccountLimitDecision> => {
      await tx
        .insert(accountLimitAccounts)
        .values({ accountId: input.accountId, updatedAt: input.now })
        .onConflictDoNothing();

      await tx
        .select()
        .from(accountLimitAccounts)
        .where(eq(accountLimitAccounts.accountId, input.accountId))
        .limit(1)
        .for('update');

      const period = utcDay(input.now);
      const paymentTransaction = {
        transaction: tx,
      } as PaymentLimitUsageTransaction;
      const walletTransaction = {
        transaction: tx,
      } as WalletLimitUsageTransaction;
      const completed = new Money(
        await this.completedUsage.getCompletedUsage(
          input.accountId,
          period.start,
          period.end,
          paymentTransaction,
        ),
        'EGP',
      );
      const active = new Money(
        await this.activeHoldUsage.getActiveUsage(
          input.accountId,
          period.start,
          period.end,
          walletTransaction,
        ),
        'EGP',
      );
      const usedAmount = completed.add(active);
      const decision = evaluateAccountLimit({
        usedAmount,
        requestedAmount: input.requestedAmount,
        maximumAmount: input.maximumAmount,
      });

      if (decision.allowed) {
        await this.auditFactory.forTransaction(tx).record({
          action: 'fraud.account_limit.checked',
          entityType: 'account_limit',
          entityId: input.accountId,
          actorId: null,
          actorType: 'SYSTEM',
          reason: 'Daily account limit check passed',
          correlationId: input.paymentId,
          details: {
            accountId: input.accountId,
            paymentId: input.paymentId,
            accountType: input.accountType,
            configuredLimit: input.maximumAmount.toFixed(2),
            usedBeforeRequest: usedAmount.toFixed(2),
            requestedAmount: input.requestedAmount.toFixed(2),
            remainingBeforeRequest: decision.usage.remainingAmount.toFixed(2),
            currency: 'EGP',
          },
        });
      }

      return decision;
    };

    if (input.transaction) {
      return work(input.transaction as DatabaseExecutor);
    }
    return this.db.transaction(work);
  }
}

function utcDay(now: Date): { start: Date; end: Date } {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}
