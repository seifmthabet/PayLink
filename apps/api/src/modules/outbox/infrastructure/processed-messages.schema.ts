import {
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { messagingSchema } from './outbox.schema.js';

/**
 * Records message IDs already processed by a given consumer so at-least-once
 * deliveries are deduplicated atomically inside the business DB transaction.
 */
export const processedMessages = messagingSchema.table(
  'processed_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    consumerName: varchar('consumer_name', { length: 120 }).notNull(),
    messageId: text('message_id').notNull(),
    eventType: varchar('event_type', { length: 200 }).notNull(),
    processedAt: timestamp('processed_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('processed_messages_consumer_message_uq').on(
      table.consumerName,
      table.messageId,
    ),
  ],
);

export type ProcessedMessageRow = typeof processedMessages.$inferSelect;
export type NewProcessedMessageRow = typeof processedMessages.$inferInsert;
