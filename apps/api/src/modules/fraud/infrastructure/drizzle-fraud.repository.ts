import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, gte, lte } from 'drizzle-orm';

import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditTransactionFactory,
} from '../../audit/index.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type { AccountPaymentBlockSnapshot } from '../domain/account-payment-block.js';
import type {
  EvaluatePaymentAttemptInput,
  FraudEvaluationResult,
  FraudRepositoryPort,
} from '../application/fraud.port.js';
import {
  accountPaymentBlocks,
  paymentAttempts,
  paymentVelocityAccounts,
} from './fraud.schema.js';

@Injectable()
export class DrizzleFraudRepository implements FraudRepositoryPort {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditFactory: AuditTransactionFactory,
  ) {}

  async findActiveBlock(
    accountId: string,
    now: Date,
  ): Promise<AccountPaymentBlockSnapshot | null> {
    const [row] = await this.db
      .select()
      .from(accountPaymentBlocks)
      .where(
        and(
          eq(accountPaymentBlocks.accountId, accountId),
          gt(accountPaymentBlocks.blockedUntil, now),
        ),
      )
      .orderBy(accountPaymentBlocks.blockedUntil)
      .limit(1);

    return row
      ? {
          id: row.id,
          accountId: row.accountId,
          startedAt: row.startedAt,
          blockedUntil: row.blockedUntil,
        }
      : null;
  }

  async evaluate(
    input: EvaluatePaymentAttemptInput,
  ): Promise<FraudEvaluationResult> {
    return this.db.transaction(async (tx) => {
      await tx
        .insert(paymentVelocityAccounts)
        .values({ accountId: input.accountId, updatedAt: input.now })
        .onConflictDoNothing();

      await tx
        .select()
        .from(paymentVelocityAccounts)
        .where(eq(paymentVelocityAccounts.accountId, input.accountId))
        .limit(1)
        .for('update');

      const active = await findActiveBlock(tx, input.accountId, input.now);
      if (active) {
        return {
          allowed: false as const,
          blockedUntil: active.blockedUntil,
        };
      }

      const [duplicate] = await tx
        .select({ id: paymentAttempts.id })
        .from(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.accountId, input.accountId),
            eq(paymentAttempts.idempotencyKey, input.idempotencyKey),
          ),
        )
        .limit(1);

      if (duplicate) {
        return { allowed: true as const, duplicate: true };
      }

      await tx
        .delete(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.accountId, input.accountId),
            lte(paymentAttempts.attemptedAt, input.windowStart),
          ),
        );

      const qualifying = await tx
        .select({ id: paymentAttempts.id })
        .from(paymentAttempts)
        .where(
          and(
            eq(paymentAttempts.accountId, input.accountId),
            gte(paymentAttempts.attemptedAt, input.windowStart),
          ),
        );

      if (qualifying.length >= input.maximumAttempts) {
        const [block] = await tx
          .insert(accountPaymentBlocks)
          .values({
            accountId: input.accountId,
            startedAt: input.now,
            blockedUntil: input.blockedUntil,
          })
          .returning();

        await this.auditFactory.forTransaction(tx).record({
          action: 'fraud.payment_account.blocked',
          entityType: 'account_payment_block',
          entityId: block.id,
          actorId: null,
          actorType: 'SYSTEM',
          reason: 'Payment velocity threshold exceeded',
          correlationId: input.idempotencyKey,
          details: {
            accountId: input.accountId,
            maximumAttempts: input.maximumAttempts,
            startedAt: input.now.toISOString(),
            blockedUntil: input.blockedUntil.toISOString(),
          },
        });

        return {
          allowed: false as const,
          blockedUntil: block.blockedUntil,
        };
      }

      await tx.insert(paymentAttempts).values({
        accountId: input.accountId,
        idempotencyKey: input.idempotencyKey,
        attemptedAt: input.now,
      });

      await tx
        .update(paymentVelocityAccounts)
        .set({ updatedAt: input.now })
        .where(eq(paymentVelocityAccounts.accountId, input.accountId));

      return { allowed: true as const, duplicate: false };
    });
  }

  async createBlock(
    accountId: string,
    startedAt: Date,
    blockedUntil: Date,
  ): Promise<AccountPaymentBlockSnapshot> {
    return this.db.transaction(async (tx) => {
      const [block] = await tx
        .insert(accountPaymentBlocks)
        .values({ accountId, startedAt, blockedUntil })
        .returning();

      await this.auditFactory.forTransaction(tx).record({
        action: 'fraud.payment_account.blocked',
        entityType: 'account_payment_block',
        entityId: block.id,
        actorId: null,
        actorType: 'SYSTEM',
        reason: 'Payment account block created',
        correlationId: accountId,
        details: {
          accountId,
          startedAt: startedAt.toISOString(),
          blockedUntil: blockedUntil.toISOString(),
        },
      });

      return {
        id: block.id,
        accountId: block.accountId,
        startedAt: block.startedAt,
        blockedUntil: block.blockedUntil,
      };
    });
  }
}

async function findActiveBlock(
  db: DatabaseExecutor,
  accountId: string,
  now: Date,
): Promise<{ blockedUntil: Date } | null> {
  const [row] = await db
    .select({ blockedUntil: accountPaymentBlocks.blockedUntil })
    .from(accountPaymentBlocks)
    .where(
      and(
        eq(accountPaymentBlocks.accountId, accountId),
        gt(accountPaymentBlocks.blockedUntil, now),
      ),
    )
    .orderBy(accountPaymentBlocks.blockedUntil)
    .limit(1);
  return row ?? null;
}
