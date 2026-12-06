import { sql } from 'drizzle-orm';
import {
  check,
  index,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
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
