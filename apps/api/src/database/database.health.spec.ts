import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { DATABASE_POOL } from './database-connection.js';
import { PostgresDatabaseHealth } from './database.health.js';

describe('PostgresDatabaseHealth', () => {
  const pool = {
    query: vi.fn(),
  };
  let health: PostgresDatabaseHealth;

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        PostgresDatabaseHealth,
        { provide: DATABASE_POOL, useValue: pool },
      ],
    }).compile();

    health = moduleRef.get<PostgresDatabaseHealth>(PostgresDatabaseHealth);
  });

  it('returns up when the readiness query succeeds', async () => {
    pool.query.mockResolvedValue({ rows: [{ '?column?': 1 }] });

    await expect(health.checkHealth()).resolves.toBe('up');
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('returns down when the readiness query fails', async () => {
    pool.query.mockRejectedValue(new Error('connection refused'));

    await expect(health.checkHealth()).resolves.toBe('down');
  });
});
