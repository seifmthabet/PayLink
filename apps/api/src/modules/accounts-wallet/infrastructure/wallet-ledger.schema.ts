import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import type { VerificationStatus } from '../application/accounts-wallet.port.js';

export const walletSchema = pgSchema('wallet');

export const users = walletSchema.table(
  'users',
  {
    id: text('id').primaryKey(),
    role: varchar('role', { length: 32 }).notNull(),
    verificationStatus: varchar('verification_status', { length: 16 })
      .$type<VerificationStatus>()
      .notNull()
      .default('BASIC'),
    email: text('email'),
    phone: text('phone'),
    uniqueIdentifier: text('unique_identifier'),
    name: text('name'),
    passwordHash: text('password_hash'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'users_role_check',
      sql`${table.role} IN ('customer', 'agent', 'support', 'admin')`,
    ),
    check(
      'users_verification_status_check',
      sql`${table.verificationStatus} IN ('BASIC', 'VERIFIED')`,
    ),
    check(
      'users_registered_profile_check',
      sql`${table.passwordHash} IS NULL OR (
        ${table.email} IS NOT NULL AND btrim(${table.email}) <> ''
        AND ${table.phone} ~ '^\\+[1-9][0-9]{7,14}$'
        AND ${table.uniqueIdentifier} IS NOT NULL
        AND btrim(${table.uniqueIdentifier}) <> ''
        AND ${table.name} IS NOT NULL
        AND btrim(${table.name}) <> ''
      )`,
    ),
    uniqueIndex('users_email_uq').on(sql`lower(${table.email})`),
    uniqueIndex('users_phone_uq').on(table.phone),
    uniqueIndex('users_unique_identifier_uq').on(table.uniqueIdentifier),
  ],
);

export const wallets = walletSchema.table(
  'wallets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex('wallets_user_id_uq').on(table.userId)],
);

export const ledgerTransactions = walletSchema.table(
  'ledger_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reference: varchar('reference', { length: 200 }).notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('ledger_transactions_reference_uq').on(table.reference),
  ],
);

export const ledgerEntries = walletSchema.table(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ledgerTransactionId: uuid('ledger_transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id),
    walletId: uuid('wallet_id')
      .notNull()
      .references(() => wallets.id),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('ledger_entries_nonzero_amount_ck', sql`${table.amount} <> 0`),
    index('ledger_entries_ledger_transaction_id_idx').on(
      table.ledgerTransactionId,
    ),
    index('ledger_entries_wallet_id_idx').on(table.walletId),
  ],
);

export const accountAuditEvents = walletSchema.table(
  'account_audit_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    action: varchar('action', { length: 100 }).notNull(),
    actorUserId: text('actor_user_id').references(() => users.id),
    targetUserId: text('target_user_id').references(() => users.id),
    previousState: jsonb('previous_state').$type<Record<
      string,
      unknown
    > | null>(),
    newState: jsonb('new_state').$type<Record<string, unknown> | null>(),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'account_audit_events_target_required_ck',
      sql`${table.action} NOT IN ('account.registered', 'wallet.created', 'account.verification.upgraded')
        OR ${table.targetUserId} IS NOT NULL`,
    ),
    check(
      'account_audit_events_actor_required_ck',
      sql`${table.action} NOT IN ('account.verification.upgraded', 'transaction_limits.updated')
        OR ${table.actorUserId} IS NOT NULL`,
    ),
    index('account_audit_events_target_user_id_idx').on(table.targetUserId),
    index('account_audit_events_actor_user_id_idx').on(table.actorUserId),
  ],
);

export const transactionLimitSettings = walletSchema.table(
  'transaction_limit_settings',
  {
    id: integer('id').primaryKey().default(1),
    basicMaxTransactionAmount: numeric('basic_max_transaction_amount', {
      precision: 19,
      scale: 2,
    }).notNull(),
    basicMaxDailyAmount: numeric('basic_max_daily_amount', {
      precision: 19,
      scale: 2,
    }).notNull(),
    basicMaxDailyCount: integer('basic_max_daily_count').notNull(),
    verifiedMaxTransactionAmount: numeric('verified_max_transaction_amount', {
      precision: 19,
      scale: 2,
    }).notNull(),
    verifiedMaxDailyAmount: numeric('verified_max_daily_amount', {
      precision: 19,
      scale: 2,
    }).notNull(),
    verifiedMaxDailyCount: integer('verified_max_daily_count').notNull(),
    updatedBy: text('updated_by')
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('transaction_limit_settings_singleton_ck', sql`${table.id} = 1`),
    check(
      'transaction_limit_settings_positive_ck',
      sql`${table.basicMaxTransactionAmount} > 0
        AND ${table.basicMaxDailyAmount} > 0
        AND ${table.basicMaxDailyCount} > 0
        AND ${table.verifiedMaxTransactionAmount} > 0
        AND ${table.verifiedMaxDailyAmount} > 0
        AND ${table.verifiedMaxDailyCount} > 0`,
    ),
  ],
);

export const paymentLimitTransactions = walletSchema.table(
  'payment_limit_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    reference: varchar('reference', { length: 200 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_limit_transactions_reference_uq').on(table.reference),
    index('payment_limit_transactions_user_day_idx').on(
      table.userId,
      table.createdAt,
    ),
    check(
      'payment_limit_transactions_positive_amount_ck',
      sql`${table.amount} > 0`,
    ),
    check(
      'payment_limit_transactions_status_ck',
      sql`${table.status} IN ('INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'UNKNOWN', 'COMPLETED', 'REJECTED', 'FAILED', 'REFUNDED')`,
    ),
  ],
);
