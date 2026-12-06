import { Inject, Injectable } from '@nestjs/common';
import type { JwtClaims } from '@nestjs/authentication';
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { Money } from '@repo/shared-kernel';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  ForbiddenDomainError,
} from '../../../common/errors/domain.error.js';
import type { AuthenticatedUser } from '../../../common/auth/auth.types.js';
import { isRole } from '../../../common/auth/roles.enum.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type {
  AccountAuditEvent,
  AccountsWalletPort,
  PaymentLimitReservation,
  RegistrationInput,
  TransactionLimits,
  VerificationResult,
} from '../application/accounts-wallet.port.js';
import {
  accountAuditEvents,
  paymentLimitTransactions,
  transactionLimitSettings,
  users,
  wallets,
} from './wallet-ledger.schema.js';

const COUNTED_PAYMENT_STATUSES = [
  'INITIATED',
  'FUNDS_HELD',
  'SENT_TO_BILLER',
  'UNKNOWN',
  'COMPLETED',
] as const;

@Injectable()
export class DrizzleAccountsWalletRepository implements AccountsWalletPort {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async resolve(claims: JwtClaims): Promise<AuthenticatedUser | null> {
    if (typeof claims.sub !== 'string' || claims.sub.trim().length === 0) {
      return null;
    }

    const [user] = await this.db
      .select({
        id: users.id,
        role: users.role,
        email: users.email,
        name: users.name,
        verificationStatus: users.verificationStatus,
      })
      .from(users)
      .where(eq(users.id, claims.sub.trim()))
      .limit(1);

    if (!user) {
      return null;
    }

    if (!isRole(user.role)) {
      return null;
    }

    return {
      id: user.id,
      role: user.role,
      ...(user.email ? { email: user.email } : {}),
      ...(user.name ? { name: user.name } : {}),
      verificationStatus: user.verificationStatus,
    };
  }

  async register(input: RegistrationInput) {
    try {
      return await this.db.transaction(async (tx) => {
        const [user] = await tx
          .insert(users)
          .values({
            id: input.id,
            role: 'customer',
            verificationStatus: 'BASIC',
            email: input.email,
            phone: input.phone,
            uniqueIdentifier: input.uniqueIdentifier,
            name: input.name,
            passwordHash: input.passwordHash,
          })
          .returning({
            id: users.id,
            role: users.role,
            verificationStatus: users.verificationStatus,
            email: users.email,
            phone: users.phone,
            name: users.name,
            createdAt: users.createdAt,
          });

        if (!user) {
          throw new Error('Registered user insert returned no row.');
        }

        const [wallet] = await tx
          .insert(wallets)
          .values({ userId: user.id })
          .returning({ id: wallets.id });

        if (!wallet) {
          throw new Error('Wallet insert returned no row.');
        }

        if (user.name === null || user.email === null || user.phone === null) {
          throw new Error('Registered account profile was incomplete.');
        }

        await this.insertAudit(tx, {
          action: 'account.registered',
          actorUserId: null,
          targetUserId: user.id,
          newState: {
            role: user.role,
            verificationStatus: user.verificationStatus,
          },
        });
        await this.insertAudit(tx, {
          action: 'wallet.created',
          actorUserId: null,
          targetUserId: user.id,
          newState: { walletId: wallet.id },
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: 'customer' as const,
          verificationStatus: 'BASIC' as const,
          walletId: wallet.id,
          createdAt: user.createdAt,
        };
      });
    } catch (error) {
      throw mapUniqueViolation(error);
    }
  }

  async upgradeVerification(
    targetUserId: string,
    actorUserId: string,
  ): Promise<VerificationResult | null> {
    return this.db.transaction(async (tx) => {
      await this.assertAdministrator(tx, actorUserId);
      if (targetUserId === actorUserId) {
        throw new ForbiddenDomainError(
          'Administrators cannot upgrade their own verification status.',
          'SELF_VERIFICATION_UPGRADE_FORBIDDEN',
        );
      }

      const [user] = await tx
        .select({
          id: users.id,
          verificationStatus: users.verificationStatus,
        })
        .from(users)
        .where(eq(users.id, targetUserId))
        .for('update');

      if (!user) {
        return null;
      }

      if (user.verificationStatus !== 'BASIC') {
        throw new ConflictDomainError(
          'Only BASIC accounts can be upgraded to VERIFIED.',
          'INVALID_VERIFICATION_TRANSITION',
          { currentStatus: user.verificationStatus },
        );
      }

      const [updated] = await tx
        .update(users)
        .set({ verificationStatus: 'VERIFIED' })
        .where(
          and(
            eq(users.id, targetUserId),
            eq(users.verificationStatus, 'BASIC'),
          ),
        )
        .returning({
          id: users.id,
          verificationStatus: users.verificationStatus,
        });

      if (!updated) {
        throw new ConflictDomainError(
          'The account verification status changed concurrently.',
          'INVALID_VERIFICATION_TRANSITION',
        );
      }

      await this.insertAudit(tx, {
        action: 'account.verification.upgraded',
        actorUserId,
        targetUserId: user.id,
        previousState: { verificationStatus: user.verificationStatus },
        newState: { verificationStatus: updated.verificationStatus },
      });

      return {
        userId: updated.id,
        verificationStatus: updated.verificationStatus,
      };
    });
  }

  async getTransactionLimits(): Promise<TransactionLimits | null> {
    const [settings] = await this.db
      .select()
      .from(transactionLimitSettings)
      .where(eq(transactionLimitSettings.id, 1));

    return settings ? toTransactionLimits(settings) : null;
  }

  async setTransactionLimits(
    limits: TransactionLimits,
    actorUserId: string,
  ): Promise<TransactionLimits> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(734822031)`);
      await this.assertAdministrator(tx, actorUserId);
      const [previous] = await tx
        .select()
        .from(transactionLimitSettings)
        .where(eq(transactionLimitSettings.id, 1))
        .for('update');

      const [updated] = await tx
        .insert(transactionLimitSettings)
        .values({
          id: 1,
          basicMaxTransactionAmount: limits.basic.maxTransactionAmount,
          basicMaxDailyAmount: limits.basic.maxDailyAmount,
          basicMaxDailyCount: limits.basic.maxDailyCount,
          verifiedMaxTransactionAmount: limits.verified.maxTransactionAmount,
          verifiedMaxDailyAmount: limits.verified.maxDailyAmount,
          verifiedMaxDailyCount: limits.verified.maxDailyCount,
          updatedBy: actorUserId,
        })
        .onConflictDoUpdate({
          target: transactionLimitSettings.id,
          set: {
            basicMaxTransactionAmount: limits.basic.maxTransactionAmount,
            basicMaxDailyAmount: limits.basic.maxDailyAmount,
            basicMaxDailyCount: limits.basic.maxDailyCount,
            verifiedMaxTransactionAmount: limits.verified.maxTransactionAmount,
            verifiedMaxDailyAmount: limits.verified.maxDailyAmount,
            verifiedMaxDailyCount: limits.verified.maxDailyCount,
            updatedBy: actorUserId,
            updatedAt: new Date(),
          },
        })
        .returning();

      if (!updated) {
        throw new Error('Transaction limit settings insert returned no row.');
      }

      await this.insertAudit(tx, {
        action: 'transaction_limits.updated',
        actorUserId,
        targetUserId: null,
        previousState: previous ? toTransactionLimits(previous) : null,
        newState: toTransactionLimits(updated),
      });

      return toTransactionLimits(updated);
    });
  }

  async reservePaymentLimit(input: {
    readonly userId: string;
    readonly reference: string;
    readonly amount: string;
  }): Promise<PaymentLimitReservation> {
    try {
      return await this.db.transaction(async (tx) => {
        const [user] = await tx
          .select({
            id: users.id,
            verificationStatus: users.verificationStatus,
          })
          .from(users)
          .where(eq(users.id, input.userId))
          .for('update');

        if (!user) {
          throw new EntityNotFoundError('User not found.', 'USER_NOT_FOUND');
        }

        const [wallet] = await tx
          .select({ id: wallets.id })
          .from(wallets)
          .where(eq(wallets.userId, input.userId))
          .limit(1);

        if (!wallet) {
          throw new EntityNotFoundError(
            'Wallet not found.',
            'WALLET_NOT_FOUND',
          );
        }

        const [settings] = await tx
          .select()
          .from(transactionLimitSettings)
          .where(eq(transactionLimitSettings.id, 1));

        if (!settings) {
          throw new DomainValidationError(
            'Transaction limits are not configured.',
            'TRANSACTION_LIMITS_NOT_CONFIGURED',
          );
        }

        const limits =
          toTransactionLimits(settings)[
            user.verificationStatus === 'VERIFIED' ? 'verified' : 'basic'
          ];
        const amount = new Money(input.amount, 'EGP');
        const maxTransactionAmount = new Money(
          limits.maxTransactionAmount,
          'EGP',
        );

        if (amount.isGreaterThan(maxTransactionAmount)) {
          throw new DomainValidationError(
            'Payment exceeds the maximum amount per transaction.',
            'TRANSACTION_AMOUNT_LIMIT_EXCEEDED',
            { maxTransactionAmount: limits.maxTransactionAmount },
          );
        }

        const dayStart = sql`(now() AT TIME ZONE 'Africa/Cairo')::date::timestamp AT TIME ZONE 'Africa/Cairo'`;
        const nextDayStart = sql`((now() AT TIME ZONE 'Africa/Cairo')::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo'`;
        const [usage] = await tx
          .select({
            count: sql<number>`count(*)::int`,
            amount: sql<string>`coalesce(sum(${paymentLimitTransactions.amount}), 0)::text`,
          })
          .from(paymentLimitTransactions)
          .where(
            and(
              eq(paymentLimitTransactions.userId, input.userId),
              inArray(
                paymentLimitTransactions.status,
                COUNTED_PAYMENT_STATUSES,
              ),
              gte(paymentLimitTransactions.createdAt, dayStart),
              lt(paymentLimitTransactions.createdAt, nextDayStart),
            ),
          );

        const currentCount = usage?.count ?? 0;
        if (currentCount + 1 > limits.maxDailyCount) {
          throw new DomainValidationError(
            'Payment exceeds the maximum daily transaction count.',
            'DAILY_TRANSACTION_COUNT_LIMIT_EXCEEDED',
            { maxDailyCount: limits.maxDailyCount },
          );
        }

        const currentAmount = new Money(usage?.amount ?? '0', 'EGP');
        const maxDailyAmount = new Money(limits.maxDailyAmount, 'EGP');
        if (currentAmount.add(amount).isGreaterThan(maxDailyAmount)) {
          throw new DomainValidationError(
            'Payment exceeds the maximum daily transaction amount.',
            'DAILY_TRANSACTION_AMOUNT_LIMIT_EXCEEDED',
            { maxDailyAmount: limits.maxDailyAmount },
          );
        }

        const [created] = await tx
          .insert(paymentLimitTransactions)
          .values({
            userId: input.userId,
            reference: input.reference,
            amount: input.amount,
            status: 'INITIATED',
          })
          .returning();

        if (!created) {
          throw new Error('Payment limit reservation returned no row.');
        }

        return {
          id: created.id,
          userId: created.userId,
          reference: created.reference,
          amount: created.amount,
          status: 'INITIATED',
          createdAt: created.createdAt,
        };
      });
    } catch (error) {
      throw mapUniqueViolation(error);
    }
  }

  async updatePaymentStatus(
    reference: string,
    status: PaymentLimitReservation['status'],
  ): Promise<void> {
    const [updated] = await this.db
      .update(paymentLimitTransactions)
      .set({ status, updatedAt: new Date() })
      .where(eq(paymentLimitTransactions.reference, reference))
      .returning({ id: paymentLimitTransactions.id });

    if (!updated) {
      throw new EntityNotFoundError(
        'Payment limit reservation not found.',
        'PAYMENT_LIMIT_RESERVATION_NOT_FOUND',
      );
    }
  }

  private insertAudit(
    executor: DatabaseExecutor,
    event: AccountAuditEvent,
  ): Promise<void> {
    return executor
      .insert(accountAuditEvents)
      .values({
        action: event.action,
        actorUserId: event.actorUserId,
        targetUserId: event.targetUserId,
        previousState: event.previousState ?? null,
        newState: event.newState ?? null,
        metadata: event.metadata ?? {},
      })
      .then(() => undefined);
  }

  private async assertAdministrator(
    executor: DatabaseExecutor,
    actorUserId: string,
  ): Promise<void> {
    const [actor] = await executor
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, actorUserId));

    if (actor?.role !== 'admin') {
      throw new ForbiddenDomainError(
        'This operation requires an administrator.',
        'ADMIN_REQUIRED',
      );
    }
  }
}

function toTransactionLimits(
  row: typeof transactionLimitSettings.$inferSelect,
) {
  return {
    basic: {
      maxTransactionAmount: row.basicMaxTransactionAmount,
      maxDailyAmount: row.basicMaxDailyAmount,
      maxDailyCount: row.basicMaxDailyCount,
    },
    verified: {
      maxTransactionAmount: row.verifiedMaxTransactionAmount,
      maxDailyAmount: row.verifiedMaxDailyAmount,
      maxDailyCount: row.verifiedMaxDailyCount,
    },
  };
}

function mapUniqueViolation(error: unknown): unknown {
  let current: unknown = error;
  const seen = new Set<object>();
  while (current && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    const candidate = current as {
      code?: unknown;
      constraint?: unknown;
      cause?: unknown;
    };

    if (candidate.code === '23505') {
      const constraint =
        typeof candidate.constraint === 'string' ? candidate.constraint : '';
      if (
        [
          'users_email_uq',
          'users_phone_uq',
          'users_unique_identifier_uq',
        ].includes(constraint)
      ) {
        return new ConflictDomainError(
          'An account already exists with one of these identity fields.',
          'ACCOUNT_ALREADY_EXISTS',
        );
      }

      if (constraint === 'payment_limit_transactions_reference_uq') {
        return new ConflictDomainError(
          'A payment with this reference already exists.',
          'PAYMENT_REFERENCE_CONFLICT',
        );
      }
    }

    current = candidate.cause;
  }

  return error;
}
