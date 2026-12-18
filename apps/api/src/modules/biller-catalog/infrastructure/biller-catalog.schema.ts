import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  integer,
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
  description: varchar('description', { length: 500 }).notNull().default(''),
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
    code: varchar('code', { length: 50 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    category: serviceCategory('category').notNull(),
    amountMode: varchar('amount_mode', { length: 8 }).notNull().default('fixed'),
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
    unique('biller_services_biller_id_code_key').on(t.billerId, t.code),
    check(
      'biller_services_amount_range',
      sql`${t.minAmount} > 0 AND ${t.minAmount} <= ${t.maxAmount}`,
    ),
    check(
      'biller_services_amount_mode_check',
      sql`${t.amountMode} IN ('fixed', 'open')`,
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
    type: varchar('type', { length: 16 }).notNull().default('string'),
    validationRegex: varchar('validation_regex', { length: 500 }).notNull(),
    minLength: integer('min_length'),
    maxLength: integer('max_length'),
    isRequired: boolean('is_required').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [
    unique('input_fields_service_id_name_key').on(t.serviceId, t.name),
    check('input_fields_type_check', sql`${t.type} IN ('string', 'number')`),
    check(
      'input_fields_length_range_check',
      sql`(${t.minLength} IS NULL OR ${t.minLength} > 0) AND (${t.maxLength} IS NULL OR ${t.maxLength} > 0) AND (${t.minLength} IS NULL OR ${t.maxLength} IS NULL OR ${t.minLength} <= ${t.maxLength})`,
    ),
  ],
);
