import { sql } from 'drizzle-orm';
import {
  date,
  check,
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

export const billerIntegrationSchema = pgSchema('biller_integration');

export const netcoBatches = billerIntegrationSchema.table(
  'netco_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    fileName: varchar('file_name', { length: 120 }).notNull(),
    content: text('content').notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    batchReference: varchar('batch_reference', { length: 120 }),
    attempts: integer('attempts').notNull().default(0),
    nextActionAt: timestamp('next_action_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
    lastError: text('last_error'),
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
      'netco_batches_status_check',
      sql`${table.status} IN ('UPLOADING', 'RETRYABLE', 'PROCESSING', 'COMPLETED', 'REJECTED', 'RESULT_INVALID')`,
    ),
    uniqueIndex('netco_batches_business_date_uq').on(table.businessDate),
    uniqueIndex('netco_batches_batch_reference_uq')
      .on(table.batchReference)
      .where(sql`${table.batchReference} IS NOT NULL`),
    index('netco_batches_due_idx').on(table.status, table.nextActionAt),
  ],
);

export const netcoBatchItems = billerIntegrationSchema.table(
  'netco_batch_items',
  {
    reference: varchar('reference', { length: 200 }).primaryKey(),
    account: varchar('account', { length: 200 }).notNull(),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    businessDate: date('business_date', { mode: 'string' }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    batchId: uuid('batch_id').references(() => netcoBatches.id),
    state: varchar('state', { length: 24 }).notNull().default('QUEUED'),
    errorCode: varchar('error_code', { length: 100 }),
    billerReference: varchar('biller_reference', { length: 200 }),
    outcomeAppliedAt: timestamp('outcome_applied_at', {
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
      'netco_batch_items_state_check',
      sql`${table.state} IN ('QUEUED', 'PROCESSING', 'PAID', 'REFUSED', 'RESULT_INVALID')`,
    ),
    check('netco_batch_items_amount_positive_ck', sql`${table.amount} > 0`),
    index('netco_batch_items_due_idx').on(
      table.businessDate,
      table.state,
      table.batchId,
    ),
    index('netco_batch_items_pending_outcome_idx')
      .on(table.outcomeAppliedAt, table.state)
      .where(sql`${table.state} IN ('PAID', 'REFUSED')`),
  ],
);
