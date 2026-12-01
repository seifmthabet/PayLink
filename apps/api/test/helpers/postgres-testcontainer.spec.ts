import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';

const containerMocks = vi.hoisted(() => {
  const stop = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const getConnectionUri = vi
    .fn<() => string>()
    .mockReturnValue('postgres://postgres:test@localhost:54321/paylink_test');

  const startedContainer = {
    stop,
    getConnectionUri,
  };

  const start = vi.fn().mockResolvedValue(startedContainer);
  const withPassword = vi.fn().mockReturnThis();
  const withUsername = vi.fn().mockReturnThis();
  const withDatabase = vi.fn().mockReturnThis();

  const containerBuilder = {
    withDatabase,
    withUsername,
    withPassword,
    start,
  };

  const PostgreSqlContainer = vi.fn(function () {
    return containerBuilder;
  });

  const poolQuery = vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] });
  const poolEnd = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const poolOn = vi.fn();

  const poolInstance = {
    ended: false,
    ending: false,
    query: poolQuery,
    end: poolEnd,
    on: poolOn,
  };

  const Pool = vi.fn(function () {
    return poolInstance;
  });

  const drizzleDb = { $client: poolInstance };
  const drizzle = vi.fn().mockReturnValue(drizzleDb);
  const migrate = vi.fn().mockResolvedValue(undefined);

  return {
    PostgreSqlContainer,
    containerBuilder,
    startedContainer,
    start,
    stop,
    getConnectionUri,
    withDatabase,
    withUsername,
    withPassword,
    Pool,
    poolInstance,
    poolQuery,
    poolEnd,
    poolOn,
    drizzle,
    drizzleDb,
    migrate,
  };
});

vi.mock('@testcontainers/postgresql', () => ({
  PostgreSqlContainer: containerMocks.PostgreSqlContainer,
}));

vi.mock('pg', () => ({
  Pool: containerMocks.Pool,
}));

vi.mock('drizzle-orm/node-postgres', () => ({
  drizzle: containerMocks.drizzle,
}));

vi.mock('drizzle-orm/node-postgres/migrator', () => ({
  migrate: containerMocks.migrate,
}));

import { startPostgresTestDatabase } from './postgres-testcontainer.js';

describe('startPostgresTestDatabase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    containerMocks.poolInstance.ended = false;
    containerMocks.poolInstance.ending = false;
    containerMocks.poolQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    containerMocks.poolEnd.mockResolvedValue(undefined);
    containerMocks.stop.mockResolvedValue(undefined);
    containerMocks.migrate.mockResolvedValue(undefined);
  });

  it('starts a PostgreSQL container, verifies readiness, and cleans up on stop()', async () => {
    const result = await startPostgresTestDatabase();

    expect(containerMocks.PostgreSqlContainer).toHaveBeenCalledWith(
      'postgres:18-alpine',
    );
    expect(containerMocks.withDatabase).toHaveBeenCalledWith('paylink_test');
    expect(containerMocks.withUsername).toHaveBeenCalledWith('postgres');
    expect(containerMocks.withPassword).toHaveBeenCalledWith('test');
    expect(containerMocks.start).toHaveBeenCalledTimes(1);
    expect(containerMocks.poolQuery).toHaveBeenCalledWith('SELECT 1');
    expect(containerMocks.drizzle).toHaveBeenCalledWith({
      client: containerMocks.poolInstance,
    });
    expect(result.connectionUri).toBe(
      'postgres://postgres:test@localhost:54321/paylink_test',
    );

    await result.stop();

    expect(containerMocks.poolEnd).toHaveBeenCalledTimes(1);
    expect(containerMocks.stop).toHaveBeenCalledTimes(1);
  });

  it('applies Drizzle migrations when migrationsFolder exists', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'paylink-migrations-'));

    try {
      const result = await startPostgresTestDatabase({
        migrationsFolder: dir,
      });

      expect(containerMocks.migrate).toHaveBeenCalledWith(
        containerMocks.drizzleDb,
        { migrationsFolder: dir },
      );

      await result.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('throws a clear error without starting a container when migrationsFolder does not exist', async () => {
    const missingFolder = join(tmpdir(), 'paylink-missing-migrations-dir');

    await expect(
      startPostgresTestDatabase({ migrationsFolder: missingFolder }),
    ).rejects.toThrow(
      `Drizzle migrations folder does not exist: ${missingFolder}`,
    );

    expect(containerMocks.PostgreSqlContainer).not.toHaveBeenCalled();
    expect(containerMocks.start).not.toHaveBeenCalled();
  });

  it('is safe and idempotent when stop() is called multiple times', async () => {
    const result = await startPostgresTestDatabase();

    await Promise.all([result.stop(), result.stop()]);
    await result.stop();

    expect(containerMocks.poolEnd).toHaveBeenCalledTimes(1);
    expect(containerMocks.stop).toHaveBeenCalledTimes(1);
  });

  it('closes the pool and stops the container if readiness check fails', async () => {
    containerMocks.poolQuery.mockRejectedValueOnce(new Error('not ready'));

    await expect(startPostgresTestDatabase()).rejects.toThrow('not ready');

    expect(containerMocks.poolEnd).toHaveBeenCalledTimes(1);
    expect(containerMocks.stop).toHaveBeenCalledTimes(1);
  });

  it('still stops the container if closing the pool throws during stop()', async () => {
    const result = await startPostgresTestDatabase();
    containerMocks.poolEnd.mockRejectedValueOnce(new Error('pool end failed'));

    await expect(result.stop()).rejects.toThrow('pool end failed');
    expect(containerMocks.stop).toHaveBeenCalledTimes(1);
  });
});
