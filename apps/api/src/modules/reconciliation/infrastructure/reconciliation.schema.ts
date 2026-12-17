import { sql } from 'drizzle-orm';
import {
  boolean,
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
      sql`length(${table.billerCode}) > 0`,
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

export const reconciliationDifferences = reconciliationSchema.table(
  'reconciliation_differences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    billerCode: varchar('biller_code', { length: 32 }).notNull(),
    settlementFileId: uuid('settlement_file_id').references(
      () => settlementFiles.id,
      { onDelete: 'set null' },
    ),
    paymentReference: varchar('payment_reference', { length: 200 }).notNull(),
    differenceType: varchar('difference_type', { length: 32 }).notNull(),
    payLinkStatus: varchar('pay_link_status', { length: 24 }),
    settlementStatus: varchar('settlement_status', { length: 24 }),
    payLinkAmount: numeric('pay_link_amount', { precision: 19, scale: 2 }),
    billerAmount: numeric('biller_amount', { precision: 19, scale: 2 }),
    supportFlagged: boolean('support_flagged').notNull().default(false),
    failedButListed: boolean('failed_but_listed').notNull().default(false),
    status: varchar('status', { length: 24 }).notNull().default('unreviewed'),
    notes: text('notes'),
    reviewedBy: varchar('reviewed_by', { length: 200 }),
    reviewedAt: timestamp('reviewed_at', {
      withTimezone: true,
      mode: 'date',
    }),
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
    check(
      'reconciliation_differences_type_check',
      sql`${table.differenceType} IN ('STATUS_MISMATCH', 'AMOUNT_MISMATCH', 'MISSING_AT_BILLER', 'MISSING_IN_PAYLINK')`,
    ),
    check(
      'reconciliation_differences_status_check',
      sql`${table.status} IN ('unreviewed', 'reviewed', 'resolved')`,
    ),
    uniqueIndex('reconciliation_differences_date_biller_ref_uq').on(
      table.businessDate,
      table.billerCode,
      table.paymentReference,
    ),
    index('reconciliation_differences_status_created_idx').on(
      table.status,
      table.createdAt,
    ),
    index('reconciliation_differences_date_biller_idx').on(
      table.businessDate,
      table.billerCode,
    ),
  ],
);
