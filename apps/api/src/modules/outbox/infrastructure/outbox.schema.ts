import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Technical schema for reliable message delivery. Kept apart from business
 * schemas because the outbox serves every module that publishes events.
 */
export const messagingSchema = pgSchema('messaging');

export const outboxMessages = messagingSchema.table(
  'outbox_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    messageId: text('message_id').notNull().unique(),
    type: varchar('type', { length: 200 }).notNull(),
    version: integer('version').notNull().default(1),
    occurredAt: timestamp('occurred_at', {
      withTimezone: true,
      mode: 'date',
    }).notNull(),
    payload: jsonb('payload').notNull(),
    publishedAt: timestamp('published_at', {
      withTimezone: true,
      mode: 'date',
    }),
    availableAt: timestamp('available_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('outbox_messages_pending_idx')
      .on(table.publishedAt, table.availableAt)
      .where(sql`${table.publishedAt} IS NULL`),
    // Payment lookups correlate by the payment id inside the JSON payload. The
    // predicate keeps the index small: only payment-related events carry it.
    index('outbox_messages_payment_id_idx')
      .on(sql`(${table.payload} ->> 'paymentId')`)
      .where(sql`${table.payload} ? 'paymentId'`),
  ],
);
