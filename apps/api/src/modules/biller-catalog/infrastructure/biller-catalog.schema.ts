import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  jsonb,
  numeric,
  pgSchema,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// One PostgreSQL schema per module (architecture rule 5).
export const catalog = pgSchema('catalog');

export const billerProtocol = catalog.enum('biller_protocol', [
  'REST_JSON',
  'SOAP_XML',
  'ASYNC_JSON',
  'BATCH_CSV',
]);

export const serviceCategory = catalog.enum('service_category', [
  'ELECTRICITY',
  'WATER',
  'MOBILE',
  'INTERNET',
]);

export const billers = catalog.table('billers', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 200 }).notNull(),
  protocol: billerProtocol('protocol').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const billerServices = catalog.table(
  'biller_services',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    billerId: uuid('biller_id')
      .notNull()
      .references(() => billers.id),
    name: varchar('name', { length: 200 }).notNull(),
    category: serviceCategory('category').notNull(),
    minAmount: numeric('min_amount', { precision: 19, scale: 2 }).notNull(),
    maxAmount: numeric('max_amount', { precision: 19, scale: 2 }).notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique('biller_services_biller_id_name_key').on(t.billerId, t.name),
    check(
      'biller_services_amount_range',
      sql`${t.minAmount} > 0 AND ${t.minAmount} <= ${t.maxAmount}`,
    ),
  ],
);

export const inputFields = catalog.table(
  'input_fields',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => billerServices.id),
    name: varchar('name', { length: 50 }).notNull(),
    label: varchar('label', { length: 200 }).notNull(),
    validationRegex: varchar('validation_regex', { length: 500 }).notNull(),
    isRequired: boolean('is_required').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [unique('input_fields_service_id_name_key').on(t.serviceId, t.name)],
);

/**
 * Durable audit trail for admin catalog actions (FR-25).
 * Events are written in the same transaction as the change they describe.
 */
export const auditEvents = catalog.table('audit_events', {
  id: uuid('id').primaryKey().defaultRandom(),
  action: varchar('action', { length: 100 }).notNull(),
  entityType: varchar('entity_type', { length: 50 }).notNull(),
  entityId: uuid('entity_id').notNull(),
  actorId: varchar('actor_id', { length: 200 }),
  details: jsonb('details')
    .$type<Record<string, unknown>>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});
