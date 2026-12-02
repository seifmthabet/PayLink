import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL) {
    return;
  }

  for (const envPath of [
    resolve(import.meta.dirname, '../../.env'),
    resolve(import.meta.dirname, '../../../../.env'),
  ]) {
    if (existsSync(envPath)) {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

export async function runMigrations(): Promise<void> {
  loadEnvIfNeeded();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run database migrations.');
  }

  const migrationsFolder = resolve(import.meta.dirname, '../../drizzle');
  if (!existsSync(migrationsFolder)) {
    throw new Error(`Drizzle migrations folder not found: ${migrationsFolder}`);
  }

  const pool = new Pool({ connectionString });
  try {
    const db = drizzle({ client: pool });
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  await runMigrations();
}
