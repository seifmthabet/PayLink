import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { HealthCheckStatus } from '../common/health/health-status.js';
import { DATABASE_POOL } from './database-connection.js';

/**
 * Injection token for the database health port.
 */
export const DATABASE_HEALTH = Symbol('DATABASE_HEALTH');

/**
 * Framework-free health port for the PostgreSQL connection.
 *
 * Controllers depend on this port instead of the raw `pg.Pool` so the
 * connectivity probe stays inside the database infrastructure module.
 */
export interface DatabaseHealth {
  checkHealth(): Promise<HealthCheckStatus>;
}

@Injectable()
export class PostgresDatabaseHealth implements DatabaseHealth {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async checkHealth(): Promise<HealthCheckStatus> {
    try {
      await this.pool.query('SELECT 1');
      return 'up';
    } catch {
      return 'down';
    }
  }
}
