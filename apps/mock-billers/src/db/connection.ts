import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

export type Db = Database.Database;

/** Change this when schema.sql changes: an older file is dropped and rebuilt. */
export const SCHEMA_VERSION = '2';

const SCHEMA_PATH = fileURLToPath(new URL('./schema.sql', import.meta.url));

/**
 * Opens the SQLite file (or `:memory:`), applies the pragmas and makes sure the
 * schema is current. The database is disposable, so a version mismatch drops
 * every table instead of migrating.
 */
export function openDatabase(path: string): Db {
  if (path !== ':memory:') {
    mkdirSync(dirname(resolve(path)), { recursive: true });
  }

  const db = new Database(path);

  db.pragma('journal_mode = WAL'); // readers do not block the writer
  db.pragma('synchronous = NORMAL'); // fast, safe enough for a mock
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');

  ensureSchema(db);

  return db;
}

export function readSchemaVersion(db: Db): string | null {
  const hasMeta = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'",
    )
    .get();

  if (hasMeta === undefined) {
    return null;
  }

  const row = db
    .prepare("SELECT value FROM meta WHERE key = 'schema_version'")
    .get() as { value: string } | undefined;

  return row?.value ?? null;
}

function ensureSchema(db: Db): void {
  if (readSchemaVersion(db) === SCHEMA_VERSION) {
    return;
  }

  dropEverything(db);
  db.exec(readFileSync(SCHEMA_PATH, 'utf8'));
  db.prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?)").run(
    SCHEMA_VERSION,
  );
}

function dropEverything(db: Db): void {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
    )
    .all() as Array<{ name: string }>;

  // Foreign keys are switched off so the tables can be dropped in any order.
  db.pragma('foreign_keys = OFF');
  for (const { name } of tables) {
    db.exec(`DROP TABLE IF EXISTS "${name}"`);
  }
  db.pragma('foreign_keys = ON');
}
