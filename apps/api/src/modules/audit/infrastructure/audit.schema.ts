import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// One PostgreSQL schema per module (architecture rule 5).
export const auditSchema = pgSchema('audit');

/**
 * Shared append-only audit trail (FR-25). The table has no updated_at and the
 * migration installs a trigger that rejects UPDATE and DELETE, following the
 * ledger's `55000` pattern.
 */
export const auditLog = auditSchema.table(
  'audit_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    action: varchar('action', { length: 100 }).notNull(),
    entityType: varchar('entity_type', { length: 50 }).notNull(),
    entityId: text('entity_id').notNull(),
    actorId: varchar('actor_id', { length: 200 }),
    actorType: varchar('actor_type', { length: 16 })
      .notNull()
      .default('SYSTEM'),
    reason: text('reason'),
    details: jsonb('details')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    correlationId: varchar('correlation_id', { length: 128 }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('audit_log_entity_idx').on(table.entityType, table.entityId),
    index('audit_log_action_idx').on(table.action),
    index('audit_log_created_at_idx').on(table.createdAt),
    index('audit_log_actor_idx').on(table.actorType, table.actorId),
    index('audit_log_correlation_id_idx')
      .on(table.correlationId)
      .where(sql`${table.correlationId} IS NOT NULL`),
    check(
      'audit_log_actor_type_check',
      sql`${table.actorType} IN ('USER', 'ADMIN', 'SYSTEM')`,
    ),
  ],
);
