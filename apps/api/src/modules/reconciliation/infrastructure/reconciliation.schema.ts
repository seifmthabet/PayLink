import { sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const reconciliationSchema = pgSchema('reconciliation');

export const settlementFiles = reconciliationSchema.table(
  'settlement_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    billerCode: varchar('biller_code', { length: 32 }).notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    content: text('content').notNull(),
    itemCount: integer('item_count').notNull(),
    receivedAt: timestamp('received_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'settlement_files_biller_code_check',
      sql`${table.billerCode} IN ('ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO')`,
    ),
    check('settlement_files_item_count_check', sql`${table.itemCount} >= 0`),
    uniqueIndex('settlement_files_identity_uq').on(
      table.billerCode,
      table.businessDate,
      table.sha256,
    ),
    index('settlement_files_business_date_idx').on(
      table.businessDate,
      table.billerCode,
    ),
  ],
);

export const reconciliationItems = reconciliationSchema.table(
  'reconciliation_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    settlementFileId: uuid('settlement_file_id')
      .notNull()
      .references(() => settlementFiles.id, { onDelete: 'cascade' }),
    reference: varchar('reference', { length: 200 }).notNull(),
    billerReference: varchar('biller_reference', { length: 200 }),
    accountReference: varchar('account_reference', { length: 200 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    settledAt: timestamp('settled_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
  },
  (table) => [
    check(
      'reconciliation_items_status_check',
      sql`${table.status} IN ('PAID', 'REFUSED')`,
    ),
    check('reconciliation_items_amount_positive_ck', sql`${table.amount} > 0`),
    uniqueIndex('reconciliation_items_file_reference_uq').on(
      table.settlementFileId,
      table.reference,
    ),
    index('reconciliation_items_reference_idx').on(table.reference),
  ],
);
