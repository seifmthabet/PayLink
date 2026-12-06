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
    accountId: text('account_id').notNull(),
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
