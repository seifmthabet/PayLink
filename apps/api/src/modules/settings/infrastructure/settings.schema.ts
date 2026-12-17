import { sql } from 'drizzle-orm';
import {
  check,
  pgSchema,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const settingsSchema = pgSchema('settings');

export const systemSettings = settingsSchema.table(
  'setting',
  {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
    type: varchar('type', { length: 16 }).notNull(),
    description: text('description'),
    updatedAt: timestamp('updated_at', {
      withTimezone: true,
      mode: 'date',
    })
      .notNull()
      .defaultNow(),
    updatedBy: text('updated_by'),
  },
  (table) => [
    check(
      'settings_type_check',
      sql`${table.type} IN ('string', 'number', 'integer', 'boolean')`,
    ),
  ],
);
