import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

// One PostgreSQL schema per module (architecture rule 5).
export const accountsSchema = pgSchema('accounts');

/**
 * The single source of account identity (`accounts.account.id` is the JWT
 * `sub`). Wallet rows reference it through a cross-schema foreign key that
 * lives only in the reviewed migration SQL, so the wallets module never
 * imports this table.
 */
export const accounts = accountsSchema.table(
  'account',
  {
    id: text('id').primaryKey(),
    role: varchar('role', { length: 32 }).notNull(),
    name: text('name'),
    email: text('email'),
    phone: varchar('phone', { length: 32 }),
    identifier: varchar('identifier', { length: 64 }),
    passwordHash: text('password_hash'),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    verificationLevel: varchar('verification_level', { length: 16 })
      .notNull()
      .default('basic'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('accounts_identifier_uq')
      .on(table.identifier)
      .where(sql`${table.identifier} IS NOT NULL`),
    uniqueIndex('accounts_phone_uq')
      .on(table.phone)
      .where(sql`${table.phone} IS NOT NULL`),
    index('accounts_role_status_idx').on(table.role, table.status),
    index('accounts_verification_level_idx').on(table.verificationLevel),
    check(
      'accounts_role_check',
      sql`${table.role} IN ('customer', 'agent', 'support', 'admin')`,
    ),
    check(
      'accounts_status_check',
      sql`${table.status} IN ('active', 'blocked')`,
    ),
    check(
      'accounts_verification_level_check',
      sql`${table.verificationLevel} IN ('basic', 'verified')`,
    ),
  ],
);

/**
 * Explicit pre-association between an agent account and a customer account.
 * Agents may initiate payments only on behalf of customers with an active
 * association row (#58).
 */
export const agentCustomerAssociations = accountsSchema.table(
  'agent_customer_associations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: text('agent_id')
      .notNull()
      .references(() => accounts.id),
    customerId: text('customer_id')
      .notNull()
      .references(() => accounts.id),
    status: varchar('status', { length: 16 }).notNull().default('active'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('accounts_agent_customer_uq').on(
      table.agentId,
      table.customerId,
    ),
    index('accounts_agent_customer_customer_idx').on(table.customerId),
    check(
      'accounts_agent_customer_distinct_ck',
      sql`${table.agentId} <> ${table.customerId}`,
    ),
    check(
      'accounts_agent_customer_status_check',
      sql`${table.status} IN ('active', 'revoked')`,
    ),
  ],
);
