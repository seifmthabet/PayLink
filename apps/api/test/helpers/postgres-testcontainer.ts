import { existsSync } from 'node:fs';
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { Database } from '../../src/database/database-connection.js';

export interface PostgresTestContainerOptions {
  image?: string;
  database?: string;
  username?: string;
  password?: string;
  /**
   * Optional path to a Drizzle migrations directory.
   * When provided, the directory must exist and migrations are applied automatically.
   */
  migrationsFolder?: string;
}

export interface StartedPostgresTestDatabase {
  container: StartedPostgreSqlContainer;
  connectionUri: string;
  pool: Pool;
  db: Database;
  stop: () => Promise<void>;
}

const DEFAULT_POSTGRES_IMAGE = 'postgres:18-alpine';

async function closePoolSafely(pool: Pool): Promise<void> {
  if (!pool.ended && !pool.ending) {
    await pool.end();
  }
}

/**
 * Starts a real PostgreSQL container for integration and end-to-end tests,
 * waits until it accepts SQL queries, optionally applies Drizzle migrations,
 * and returns a `stop()` handle that closes the pool and stops the container.
 */
export async function startPostgresTestDatabase(
  options: PostgresTestContainerOptions = {},
): Promise<StartedPostgresTestDatabase> {
  if (
    options.migrationsFolder !== undefined &&
    !existsSync(options.migrationsFolder)
  ) {
    throw new Error(
      `Drizzle migrations folder does not exist: ${options.migrationsFolder}`,
    );
  }

  const image = options.image ?? DEFAULT_POSTGRES_IMAGE;
  const database = options.database ?? 'paylink_test';
  const username = options.username ?? 'postgres';
  const password = options.password ?? 'test';

  const container = await new PostgreSqlContainer(image)
    .withDatabase(database)
    .withUsername(username)
    .withPassword(password)
    .start();

  const connectionUri = container.getConnectionUri();
  const pool = new Pool({
    connectionString: connectionUri,
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });

  // Avoid unhandled error events if the container shuts down unexpectedly.
  pool.on('error', () => {
    // Expected during abrupt container teardown or connection resets.
  });

  try {
    await pool.query('SELECT 1');

    const db: Database = drizzle({ client: pool });

    if (options.migrationsFolder !== undefined) {
      await migrate(db, { migrationsFolder: options.migrationsFolder });
    }

    let stopPromise: Promise<void> | undefined;
    const stop = (): Promise<void> => {
      if (!stopPromise) {
        stopPromise = (async () => {
          try {
            await closePoolSafely(pool);
          } finally {
            await container.stop();
          }
        })();
      }
      return stopPromise;
    };

    return {
      container,
      connectionUri,
      pool,
      db,
      stop,
    };
  } catch (error) {
    // Ensure a failed readiness check or migration never leaks a running container.
    try {
      await closePoolSafely(pool);
    } finally {
      await container.stop();
    }
    throw error;
  }
}
