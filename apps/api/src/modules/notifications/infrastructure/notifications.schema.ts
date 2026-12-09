import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// One PostgreSQL schema per module (architecture rule 5).
export const notificationsSchema = pgSchema('notifications');

/**
 * Customer/agent notification records rendered from domain event envelopes.
 * `recipient_id` and `payment_id` are logical references to `accounts` and
 * `payments` so this schema never imports other modules' Drizzle tables.
 */
export const notifications = notificationsSchema.table(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    recipientId: text('recipient_id').notNull(),
    paymentId: uuid('payment_id'),
    eventType: varchar('event_type', { length: 200 }).notNull(),
    messageId: text('message_id'),
    templateCode: varchar('template_code', { length: 100 }).notNull(),
    channel: varchar('channel', { length: 16 }).notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    params: jsonb('params')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    status: varchar('status', { length: 24 }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastAttemptAt: timestamp('last_attempt_at', {
      withTimezone: true,
      mode: 'date',
    }),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('notifications_recipient_id_idx').on(table.recipientId),
    index('notifications_payment_id_idx').on(table.paymentId),
    index('notifications_status_idx').on(table.status),
    index('notifications_event_type_idx').on(table.eventType),
    uniqueIndex('notifications_message_channel_uq')
      .on(table.messageId, table.channel)
      .where(sql`${table.messageId} IS NOT NULL`),
    check(
      'notifications_channel_check',
      sql`${table.channel} IN ('sms', 'email', 'push')`,
    ),
    check(
      'notifications_status_check',
      sql`${table.status} IN ('pending', 'sent', 'failed', 'undelivered')`,
    ),
    check('notifications_attempts_non_negative_ck', sql`${table.attempts} >= 0`),
  ],
);

/**
 * Append-only delivery attempt log linked to a parent notification row.
 */
export const notificationAttempts = notificationsSchema.table(
  'notification_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    notificationId: uuid('notification_id')
      .notNull()
      .references(() => notifications.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull(),
    channel: varchar('channel', { length: 16 }).notNull(),
    status: varchar('status', { length: 16 }).notNull(),
    providerMessageId: text('provider_message_id'),
    errorCode: varchar('error_code', { length: 64 }),
    errorMessage: text('error_message'),
    attemptedAt: timestamp('attempted_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('notification_attempts_notification_attempt_uq').on(
      table.notificationId,
      table.attemptNumber,
    ),
    index('notification_attempts_notification_id_idx').on(
      table.notificationId,
    ),
    check(
      'notification_attempts_attempt_number_positive_ck',
      sql`${table.attemptNumber} > 0`,
    ),
    check(
      'notification_attempts_channel_check',
      sql`${table.channel} IN ('sms', 'email', 'push')`,
    ),
    check(
      'notification_attempts_status_check',
      sql`${table.status} IN ('sent', 'failed')`,
    ),
  ],
);

export type NotificationRow = typeof notifications.$inferSelect;
export type NewNotificationRow = typeof notifications.$inferInsert;
export type NotificationAttemptRow = typeof notificationAttempts.$inferSelect;
export type NewNotificationAttemptRow = typeof notificationAttempts.$inferInsert;
