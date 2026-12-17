import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte, lt, sql } from 'drizzle-orm';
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
import {
  ConflictDomainError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type {
  AccountLimitDecision,
  AccountLimitType,
} from '../domain/account-limit.js';
import { evaluateAccountLimit } from '../domain/account-limit.js';
import type {
  AccountLimitRepositoryPort,
} from '../application/reserve-account-limit.use-case.js';
import type {
  AccountLimitTransactionOptions,
  FinalizeAccountLimitInput,
  ReleaseAccountLimitInput,
} from '../application/account-limit.port.js';
import {
  accountLimitAccounts,
  accountLimitReservations,
} from './fraud.schema.js';
import {
  PAYMENT_LIMIT_USAGE_PORT,
  type PaymentLimitUsagePort,
  type PaymentLimitUsageTransaction,
} from '../../payments/index.js';

@Injectable()
export class DrizzleAccountLimitRepository
  implements AccountLimitRepositoryPort
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditFactory: AuditTransactionFactory,
    @Inject(PAYMENT_LIMIT_USAGE_PORT)
    private readonly usage: PaymentLimitUsagePort,
  ) {}

  async reserve(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly requestedAmount: Money;
      readonly maximumAmount: Money;
      readonly accountType: AccountLimitType;
      readonly now: Date;
    },
    options?: AccountLimitTransactionOptions,
  ): Promise<AccountLimitDecision> {
    return this.runInTransaction(options?.transaction, async (tx) => {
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

      const [existing] = await tx
        .select()
        .from(accountLimitReservations)
        .where(eq(accountLimitReservations.paymentId, input.paymentId))
        .limit(1);

      if (existing) {
        if (existing.accountId !== input.accountId) {
          throw new ConflictDomainError(
            'The payment is already reserved for another account.',
            'ACCOUNT_LIMIT_PAYMENT_ACCOUNT_MISMATCH',
          );
        }
        if (existing.amount !== input.requestedAmount.toFixed(2)) {
          throw new ConflictDomainError(
            'The payment id was reused with a different amount.',
            'ACCOUNT_LIMIT_PAYMENT_AMOUNT_MISMATCH',
          );
        }
        if (existing.status === 'RELEASED') {
          throw new ConflictDomainError(
            'The account limit reservation was released for this payment.',
            'ACCOUNT_LIMIT_RESERVATION_RELEASED',
          );
        }

        const transaction = { transaction: tx } as PaymentLimitUsageTransaction;
        const completed = new Money(
          await this.usage.getCompletedUsage(
            input.accountId,
            existing.periodStart,
            existing.periodEnd,
            transaction,
          ),
          'EGP',
        );
        const [activeRow] = await tx
          .select({
            amount: sql<string>`coalesce(sum(${accountLimitReservations.amount}), 0)::numeric(19, 2)`,
          })
          .from(accountLimitReservations)
          .where(
            and(
              eq(accountLimitReservations.accountId, input.accountId),
              eq(accountLimitReservations.status, 'ACTIVE'),
              gte(accountLimitReservations.periodStart, existing.periodStart),
              lt(accountLimitReservations.periodStart, existing.periodEnd),
            ),
          );
        const active = new Money(activeRow?.amount ?? '0.00', 'EGP');
        const usedBeforeDuplicate =
          existing.status === 'ACTIVE'
            ? completed.add(active.subtract(new Money(existing.amount, 'EGP')))
            : completed.add(active);
        return evaluateAccountLimit({
          usedAmount: usedBeforeDuplicate,
          requestedAmount: input.requestedAmount,
          maximumAmount: input.maximumAmount,
          duplicate: true,
        });
      }

      const period = utcDay(input.now);
      const transaction = { transaction: tx } as PaymentLimitUsageTransaction;
      const completed = new Money(
        await this.usage.getCompletedUsage(
          input.accountId,
          period.start,
          period.end,
          transaction,
        ),
        'EGP',
      );
      const [activeRow] = await tx
        .select({
          amount: sql<string>`coalesce(sum(${accountLimitReservations.amount}), 0)::numeric(19, 2)`,
        })
        .from(accountLimitReservations)
        .where(
          and(
            eq(accountLimitReservations.accountId, input.accountId),
            eq(accountLimitReservations.status, 'ACTIVE'),
            gte(accountLimitReservations.periodStart, period.start),
            lt(accountLimitReservations.periodStart, period.end),
          ),
        );

      const usedAmount = completed.add(
        new Money(activeRow?.amount ?? '0.00', 'EGP'),
      );
      const decision = evaluateAccountLimit({
        usedAmount,
        requestedAmount: input.requestedAmount,
        maximumAmount: input.maximumAmount,
      });

      if (!decision.allowed) {
        return decision;
      }

      const [reservation] = await tx
        .insert(accountLimitReservations)
        .values({
          accountId: input.accountId,
          paymentId: input.paymentId,
          amount: input.requestedAmount.toFixed(2),
          accountType: input.accountType,
          status: 'ACTIVE',
          periodStart: period.start,
          periodEnd: period.end,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoNothing({
          target: accountLimitReservations.paymentId,
        })
        .returning();

      if (!reservation) {
        const [raced] = await tx
          .select()
          .from(accountLimitReservations)
          .where(eq(accountLimitReservations.paymentId, input.paymentId))
          .limit(1);
        if (
          !raced ||
          raced.accountId !== input.accountId ||
          raced.amount !== input.requestedAmount.toFixed(2)
        ) {
          throw new ConflictDomainError(
            'The payment reservation conflicted with another request.',
            'ACCOUNT_LIMIT_RESERVATION_CONFLICT',
          );
        }
        return evaluateAccountLimit({
          usedAmount,
          requestedAmount: input.requestedAmount,
          maximumAmount: input.maximumAmount,
          duplicate: true,
        });
      }

      await this.auditFactory.forTransaction(tx).record({
        action: 'fraud.account_limit.reserved',
        entityType: 'account_limit_reservation',
        entityId: reservation.id,
        actorId: null,
        actorType: 'SYSTEM',
        reason: 'Account limit reservation created',
        correlationId: input.paymentId,
        details: {
          accountId: input.accountId,
          paymentId: input.paymentId,
          accountType: input.accountType,
          configuredLimit: input.maximumAmount.toFixed(2),
          usedBeforeRequest: usedAmount.toFixed(2),
          requestedAmount: input.requestedAmount.toFixed(2),
          remainingBeforeRequest: decision.usage.remainingAmount.toFixed(2),
          status: 'ACTIVE',
          currency: 'EGP',
        },
      });

      return decision;
    });
  }

  async finalize(
    input: FinalizeAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void> {
    await this.runInTransaction(options?.transaction, async (tx) => {
      const [reservation] = await tx
        .select()
        .from(accountLimitReservations)
        .where(eq(accountLimitReservations.paymentId, input.paymentId))
        .limit(1)
        .for('update');

      if (!reservation) {
        if (options?.ignoreMissing) {
          return;
        }
        throw new EntityNotFoundError(
          'Account limit reservation not found.',
          'ACCOUNT_LIMIT_RESERVATION_NOT_FOUND',
          { paymentId: input.paymentId },
        );
      }
      assertReservationIdentity(reservation, input.accountId, input.amount);
      if (reservation.status === 'FINALIZED') return;
      if (reservation.status !== 'ACTIVE') {
        throw new ConflictDomainError(
          'The account limit reservation is no longer active.',
          'ACCOUNT_LIMIT_RESERVATION_NOT_ACTIVE',
        );
      }

      const now = new Date();
      await tx
        .update(accountLimitReservations)
        .set({
          status: 'FINALIZED',
          finalizedAt: now,
          updatedAt: now,
        })
        .where(eq(accountLimitReservations.id, reservation.id));

      await this.auditFactory.forTransaction(tx).record({
        action: 'fraud.account_limit.finalized',
        entityType: 'account_limit_reservation',
        entityId: reservation.id,
        actorId: null,
        actorType: 'SYSTEM',
        reason: 'Account limit reservation finalized',
        correlationId: input.paymentId,
        details: {
          accountId: input.accountId,
          paymentId: input.paymentId,
          amount: reservation.amount,
          status: 'FINALIZED',
        },
      });
    });
  }

  async release(
    input: ReleaseAccountLimitInput,
    options?: AccountLimitTransactionOptions,
  ): Promise<void> {
    await this.runInTransaction(options?.transaction, async (tx) => {
      const [reservation] = await tx
        .select()
        .from(accountLimitReservations)
        .where(eq(accountLimitReservations.paymentId, input.paymentId))
        .limit(1)
        .for('update');

      if (!reservation) {
        if (options?.ignoreMissing) {
          return;
        }
        throw new EntityNotFoundError(
          'Account limit reservation not found.',
          'ACCOUNT_LIMIT_RESERVATION_NOT_FOUND',
          { paymentId: input.paymentId },
        );
      }
      assertReservationIdentity(reservation, input.accountId, input.amount);
      if (reservation.status === 'RELEASED') return;
      if (reservation.status !== 'ACTIVE') {
        throw new ConflictDomainError(
          'The account limit reservation cannot be released.',
          'ACCOUNT_LIMIT_RESERVATION_NOT_ACTIVE',
        );
      }

      const now = new Date();
      await tx
        .update(accountLimitReservations)
        .set({
          status: 'RELEASED',
          releasedAt: now,
          updatedAt: now,
        })
        .where(eq(accountLimitReservations.id, reservation.id));

      await this.auditFactory.forTransaction(tx).record({
        action: 'fraud.account_limit.released',
        entityType: 'account_limit_reservation',
        entityId: reservation.id,
        actorId: null,
        actorType: 'SYSTEM',
        reason: input.reason?.trim() || 'Account limit reservation released',
        correlationId: input.paymentId,
        details: {
          accountId: input.accountId,
          paymentId: input.paymentId,
          amount: reservation.amount,
          status: 'RELEASED',
        },
      });
    });
  }

  private async runInTransaction<T>(
    transaction: unknown,
    work: (tx: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    if (transaction !== undefined) {
      return work(transaction as DatabaseExecutor);
    }
    return this.db.transaction((tx) => work(tx));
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

function assertReservationIdentity(
  reservation: typeof accountLimitReservations.$inferSelect,
  accountId: string,
  amount: string,
): void {
  if (reservation.accountId !== accountId) {
    throw new ConflictDomainError(
      'The reservation belongs to another account.',
      'ACCOUNT_LIMIT_PAYMENT_ACCOUNT_MISMATCH',
    );
  }
  if (reservation.amount !== new Money(amount, 'EGP').toFixed(2)) {
    throw new ConflictDomainError(
      'The payment id was reused with a different amount.',
      'ACCOUNT_LIMIT_PAYMENT_AMOUNT_MISMATCH',
    );
  }
}
