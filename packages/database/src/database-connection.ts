import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/**
 * Injection token for the managed PostgreSQL connection pool (`pg.Pool`).
 */
export const DATABASE_POOL = Symbol('DATABASE_POOL');

/**
 * Injection token for the Drizzle ORM database instance.
 */
export const DATABASE_CONNECTION = Symbol('DATABASE_CONNECTION');

/**
 * Shared TypeScript type for services and repositories injecting `DATABASE_CONNECTION`.
 */
export type Database = NodePgDatabase;

/**
 * A query executor: either the pooled Drizzle database or a transaction handle.
 * Adapters accept this narrower type so they can run both standalone and inside
 * a unit of work.
 */
export type DatabaseExecutor = Pick<
  Database,
  'select' | 'insert' | 'update' | 'delete'
>;
