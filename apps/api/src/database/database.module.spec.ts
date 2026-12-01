import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import { vi } from 'vitest';
import {
  DATABASE_CONNECTION,
  DATABASE_POOL,
  type Database,
} from './database-connection.js';
import { DatabaseModule } from './database.module.js';

describe('DatabaseModule', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('throws when DATABASE_URL is not configured', async () => {
    delete process.env.DATABASE_URL;

    await expect(
      Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          DatabaseModule,
        ],
      }).compile(),
    ).rejects.toThrow('Configuration key "DATABASE_URL" does not exist');
  });

  it('provides the PostgreSQL pool and Drizzle database and closes the pool on shutdown', async () => {
    process.env.DATABASE_URL = 'postgres://postgres:dev@localhost:5432/paylink';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DatabaseModule,
      ],
    }).compile();

    const pool = moduleRef.get<Pool>(DATABASE_POOL);
    const db = moduleRef.get<Database & { $client: Pool }>(DATABASE_CONNECTION);

    expect(pool).toBeDefined();
    expect(db).toBeDefined();
    expect(db.$client).toBe(pool);
    expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);

    const endSpy = vi.spyOn(pool, 'end');
    await moduleRef.close();

    expect(endSpy).toHaveBeenCalledTimes(1);
    expect(pool.ended).toBe(true);
  });

  it('skips ending the pool on shutdown if it has already ended', async () => {
    process.env.DATABASE_URL = 'postgres://postgres:dev@localhost:5432/paylink';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        DatabaseModule,
      ],
    }).compile();

    const pool = moduleRef.get<Pool>(DATABASE_POOL);
    await pool.end();

    const endSpy = vi.spyOn(pool, 'end');
    await moduleRef.close();

    expect(endSpy).not.toHaveBeenCalled();
  });
});
