import { sql } from 'drizzle-orm';
import {
  char,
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

export const walletSchema = pgSchema('wallet');

/**
 * Wallet kinds. System wallets (biller clearing, platform fee) are added in
 * #35; #33 only creates CUSTOMER and AGENT wallets.
 */
export const WALLET_TYPES = [
  'CUSTOMER',
  'AGENT',
  'PLATFORM_FEE',
  'BILLER_CLEARING',
] as const;

/**
 * An account owns at most one wallet. `account_id` is a plain text column on
 * purpose: the cross-schema foreign key to `accounts.account(id)` is added in
 * the reviewed migration SQL, so the wallets module never imports the
 * accounts Drizzle schema.
 */
export const wallets = walletSchema.table(
  'wallets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: text('account_id'),
    systemKey: text('system_key'),
    walletType: varchar('wallet_type', { length: 20 })
      .notNull()
      .default('CUSTOMER'),
    currency: char('currency', { length: 3 }).notNull().default('EGP'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('wallets_account_id_uq').on(table.accountId),
    uniqueIndex('wallets_system_key_uq').on(table.systemKey).where(sql`${table.systemKey} IS NOT NULL`),
    check('wallets_owner_ck', sql`(${table.accountId} IS NOT NULL AND ${table.systemKey} IS NULL) OR (${table.accountId} IS NULL AND ${table.systemKey} IS NOT NULL)`),
    check(
      'wallets_wallet_type_check',
      sql`${table.walletType} IN ('CUSTOMER', 'AGENT', 'PLATFORM_FEE', 'BILLER_CLEARING')`,
    ),
    check(
      'wallets_currency_check',
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
  ],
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
    bucket: varchar('bucket', { length: 16 }).notNull().default('AVAILABLE'),
    entryType: varchar('entry_type', { length: 32 }).notNull().default('ADJUSTMENT'),
    holdId: uuid('hold_id').references(() => walletHolds.id),
    paymentId: uuid('payment_id'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('ledger_entries_nonzero_amount_ck', sql`${table.amount} <> 0`),
    check('ledger_entries_bucket_check', sql`${table.bucket} IN ('AVAILABLE', 'HELD')`),
    check('ledger_entries_entry_type_check', sql`${table.entryType} IN ('TOPUP', 'HOLD', 'HOLD_RELEASE', 'CHARGE', 'FEE_INCOME', 'COMMISSION', 'REFUND', 'ADJUSTMENT')`),
    index('ledger_entries_ledger_transaction_id_idx').on(
      table.ledgerTransactionId,
    ),
    index('ledger_entries_wallet_id_idx').on(table.walletId),
    index('ledger_entries_wallet_bucket_idx').on(table.walletId, table.bucket),
    index('ledger_entries_payment_id_idx').on(table.paymentId),
  ],
);

export const walletHolds = walletSchema.table(
  'holds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    walletId: uuid('wallet_id').notNull().references(() => wallets.id),
    paymentId: uuid('payment_id').notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    status: varchar('status', { length: 16 }).notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    capturedAt: timestamp('captured_at', { withTimezone: true, mode: 'date' }),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    uniqueIndex('holds_payment_id_uq').on(table.paymentId),
    index('holds_wallet_status_idx').on(table.walletId, table.status),
    check('holds_amount_positive_ck', sql`${table.amount} > 0`),
    check('holds_status_check', sql`${table.status} IN ('ACTIVE', 'CAPTURED', 'RELEASED')`),
    check('holds_status_timestamps_ck', sql`(${table.status} = 'ACTIVE' AND ${table.capturedAt} IS NULL AND ${table.releasedAt} IS NULL) OR (${table.status} = 'CAPTURED' AND ${table.capturedAt} IS NOT NULL AND ${table.releasedAt} IS NULL) OR (${table.status} = 'RELEASED' AND ${table.releasedAt} IS NOT NULL AND ${table.capturedAt} IS NULL)`),
  ],
);
