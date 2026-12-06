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

export const walletSchema = pgSchema('wallet');

export const users = walletSchema.table(
  'users',
  {
    id: text('id').primaryKey(),
    role: varchar('role', { length: 32 }).notNull(),
    email: text('email'),
    name: text('name'),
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
  (table) => [
    uniqueIndex('wallets_user_id_uq').on(table.userId),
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
