import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  jsonb,
  pgSchema,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const feesSchema = pgSchema('fees');

export const feePolicies = feesSchema.table(
  'fee_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    billerId: uuid('biller_id'),
    category: varchar('category', { length: 20 }),
    strategyType: varchar('strategy_type', { length: 20 }).notNull(),
    config: jsonb('config').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check(
      'fees_policy_target_ck',
      sql`(${table.billerId} IS NOT NULL AND ${table.category} IS NULL) OR (${table.billerId} IS NULL AND ${table.category} IS NOT NULL)`,
    ),
    check(
      'fees_policy_strategy_ck',
      sql`${table.strategyType} IN ('FIXED', 'PERCENTAGE', 'TIERED')`,
    ),
  ],
);

export const feePromotions = feesSchema.table(
  'fee_promotions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    billerId: uuid('biller_id').notNull(),
    startDate: timestamp('start_date', { withTimezone: true }).notNull(),
    endDate: timestamp('end_date', { withTimezone: true }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      'fees_promotion_interval_ck',
      sql`${table.startDate} < ${table.endDate}`,
    ),
  ],
);
