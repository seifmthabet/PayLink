import {
  index,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const fraudSchema = pgSchema('fraud');

export const paymentVelocityAccounts = fraudSchema.table(
  'payment_velocity_accounts',
  {
    accountId: text('account_id').primaryKey(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
  },
);
export const paymentAttempts = fraudSchema.table(
  'payment_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: text('account_id').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    attemptedAt: timestamp('attempted_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
  },
  (table) => [
    uniqueIndex('fraud_payment_attempt_account_key_uq').on(
      table.accountId,
      table.idempotencyKey,
    ),
    index('fraud_payment_attempt_account_time_idx').on(
      table.accountId,
      table.attemptedAt,
    ),
  ],
);

export const accountPaymentBlocks = fraudSchema.table(
  'account_payment_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: text('account_id').notNull(),
    startedAt: timestamp('started_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    blockedUntil: timestamp('blocked_until', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull().defaultNow(),
  },
  (table) => [
    index('fraud_account_payment_block_account_until_idx').on(
      table.accountId,
      table.blockedUntil,
    ),
  ],
);

export const accountLimitAccounts = fraudSchema.table(
  'account_limit_accounts',
  {
    accountId: text('account_id').primaryKey(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull().defaultNow(),
  },
);
