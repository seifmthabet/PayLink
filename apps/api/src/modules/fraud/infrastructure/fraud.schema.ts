import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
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

export const accountLimitReservations = fraudSchema.table(
  'account_limit_reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: text('account_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    accountType: varchar('account_type', { length: 16 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'),
    periodStart: timestamp('period_start', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    periodEnd: timestamp('period_end', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull().defaultNow(),
    finalizedAt: timestamp('finalized_at', {
      withTimezone: true,
      mode: 'date',
    }),
    releasedAt: timestamp('released_at', {
      withTimezone: true,
      mode: 'date',
    }),
  },
  (table) => [
    uniqueIndex('fraud_account_limit_payment_uq').on(table.paymentId),
    index('fraud_account_limit_account_status_period_idx').on(
      table.accountId,
      table.status,
      table.periodStart,
    ),
    check(
      'fraud_account_limit_account_type_check',
      sql`${table.accountType} IN ('basic', 'verified')`,
    ),
    check(
      'fraud_account_limit_status_check',
      sql`${table.status} IN ('ACTIVE', 'FINALIZED', 'RELEASED')`,
    ),
    check(
      'fraud_account_limit_amount_positive_ck',
      sql`${table.amount} > 0`,
    ),
  ],
);
