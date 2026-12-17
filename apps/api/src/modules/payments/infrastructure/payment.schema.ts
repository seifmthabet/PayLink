import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  jsonb,
  numeric,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// One PostgreSQL schema per module (architecture rule 5).
export const paymentsSchema = pgSchema('payments');

/**
 * The payment lifecycle row. `version` is a bigint on purpose: it is the
 * optimistic-concurrency counter, and PostgreSQL's native counter type avoids
 * an artificial 32-bit ceiling.
 */
export const payments = paymentsSchema.table(
  'payment',
  {
    id: uuid('id').primaryKey(),
    reference: varchar('reference', { length: 100 }).notNull(),
    customerId: text('customer_id').notNull(),
    /**
     * Account funding the payment and owning applicable payment limits.
     * Backfilled from `customer_id` for historical rows; equals `agent_id` for
     * agent-funded payments (#58). Cross-schema FK to `accounts.account(id)`
     * lives in the reviewed migration SQL.
     */
    payingAccountId: text('paying_account_id').notNull(),
    /**
     * Wallet debited by the hold/capture flow. Nullable for historical rows;
     * new payments always set it. Cross-schema FK to `wallet.wallets(id)` lives
     * in the reviewed migration SQL.
     */
    payingWalletId: uuid('paying_wallet_id'),
    billerId: text('biller_id').notNull(),
    /**
     * Chosen biller service. Nullable for historical rows created before the
     * column existed; new payments always set it. The cross-schema foreign key
     * to `catalog.biller_services(id)` lives in the reviewed migration SQL so
     * payments never imports another module's Drizzle schema.
     */
    serviceId: uuid('service_id'),
    agentId: text('agent_id'),
    agentWalletId: uuid('agent_wallet_id'),
    billAccountRef: varchar('bill_account_ref', { length: 200 }),
    billerReference: varchar('biller_reference', { length: 200 }),
    amount: numeric('amount', { precision: 19, scale: 2 }).notNull(),
    fee: numeric('fee', { precision: 19, scale: 2 }).notNull(),
    commission: numeric('commission', { precision: 19, scale: 2 }).notNull(),
    total: numeric('total', { precision: 19, scale: 2 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    failureReason: text('failure_reason'),
    failureCode: varchar('failure_code', { length: 64 }),
    billerFailureCode: varchar('biller_failure_code', { length: 32 }),
    version: bigint('version', { mode: 'number' }).notNull().default(0),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
  },
  (table) => [
    uniqueIndex('payments_reference_uq').on(table.reference),
    index('payments_customer_id_idx').on(table.customerId),
    index('payments_paying_account_status_updated_idx').on(
      table.payingAccountId,
      table.status,
      table.updatedAt,
    ),
    index('payments_status_idx').on(table.status),
    check(
      'payments_status_check',
      sql`${table.status} IN ('INITIATED', 'FUNDS_HELD', 'SENT_TO_BILLER', 'COMPLETED', 'REJECTED', 'FAILED', 'UNKNOWN', 'REFUNDED')`,
    ),
    check('payments_amount_positive_ck', sql`${table.amount} > 0`),
    check(
      'payments_fee_non_negative_ck',
      sql`${table.fee} >= 0`,
    ),
    check(
      'payments_commission_ck',
      sql`${table.commission} >= 0 AND ${table.commission} <= ${table.fee}`,
    ),
    check(
      'payments_total_ck',
      sql`${table.total} > 0 AND ${table.total} = ${table.amount} + ${table.fee}`,
    ),
    check('payments_version_non_negative_ck', sql`${table.version} >= 0`),
  ],
);

/**
 * One append-only row per applied lifecycle transition. `payment_version` is
 * the version after the transition, so it both orders the history and makes
 * replaying a save harmless through its unique index.
 */
export const paymentHistory = paymentsSchema.table(
  'payment_history',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    paymentVersion: bigint('payment_version', {
      mode: 'number',
    }).notNull(),
    fromStatus: varchar('from_status', { length: 24 }).notNull(),
    toStatus: varchar('to_status', { length: 24 }).notNull(),
    triggerEvent: varchar('trigger_event', { length: 64 }).notNull(),
    note: text('note'),
    /**
     * Who triggered the transition: the authenticated actor id, or the system
     * component id recorded by the outcome handler. Rows written before this
     * column existed keep `NULL`.
     */
    actorId: varchar('actor_id', { length: 100 }),
    /**
     * Small, allowlisted context for the transition (for example the outcome
     * source). Never a raw biller payload. Rows written before this column
     * existed keep `{}`.
     */
    metadata: jsonb('metadata').notNull().default({}),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
  },
  (table) => [
    uniqueIndex('payment_history_payment_version_uq').on(
      table.paymentId,
      table.paymentVersion,
    ),
    index('payment_history_payment_id_idx').on(table.paymentId),
  ],
);

/**
 * Callback identity is scoped to the biller reference and outcome, not the
 * delivery attempt, because billers may retry the same event with new IDs.
 */
export const billerCallbackEvents = paymentsSchema.table(
  'biller_callback_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    billerCode: varchar('biller_code', { length: 50 }).notNull(),
    externalReference: varchar('external_reference', { length: 200 }).notNull(),
    status: varchar('status', { length: 24 }).notNull(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id),
    receivedAt: timestamp('received_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('payment_biller_callback_identity_uq').on(
      table.billerCode,
      table.externalReference,
      table.status,
    ),
    index('payment_biller_callback_payment_id_idx').on(table.paymentId),
  ],
);

export type PaymentRow = typeof payments.$inferSelect;
export type NewPaymentRow = typeof payments.$inferInsert;
export type PaymentHistoryRow = typeof paymentHistory.$inferSelect;
export type NewPaymentHistoryRow = typeof paymentHistory.$inferInsert;
