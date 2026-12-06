import {
  Global,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { DatabaseConfig } from '../config/database.config.js';
import {
  DATABASE_CONNECTION,
  DATABASE_POOL,
  type Database,
} from './database-connection.js';
import { DATABASE_HEALTH, PostgresDatabaseHealth } from './database.health.js';

@Global()
@Module({
  providers: [
    PostgresDatabaseHealth,
    {
      provide: DATABASE_HEALTH,
      useExisting: PostgresDatabaseHealth,
    },
    {
      provide: DATABASE_POOL,
      useFactory: (configService: ConfigService): Pool => {
        const logger = new Logger(DatabaseModule.name);
        const dbConfig = configService.get<DatabaseConfig>('database');
        const connectionString =
          dbConfig?.url || configService.getOrThrow<string>('DATABASE_URL');

        const pool = new Pool({
          connectionString,
          max: dbConfig?.maxPoolSize ?? 10,
          idleTimeoutMillis: dbConfig?.idleTimeoutMs ?? 30_000,
          connectionTimeoutMillis: dbConfig?.connectionTimeoutMs ?? 10_000,
        });

        // Prevent unhandled 'error' events from crashing Node when an idle client disconnects.
        pool.on('error', (error: Error) => {
          logger.error('Unexpected PostgreSQL pool error', error.stack);
        });

        return pool;
      },
      inject: [ConfigService],
    },
    {
      provide: DATABASE_CONNECTION,
      useFactory: (pool: Pool): Database => drizzle({ client: pool }),
      inject: [DATABASE_POOL],
    },
  ],
  exports: [DATABASE_POOL, DATABASE_CONNECTION, DATABASE_HEALTH],
})
export class DatabaseModule implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(signal?: string): Promise<void> {
    if (this.pool.ended || this.pool.ending) {
      return;
    }

    this.logger.log(
      `Closing PostgreSQL connection pool${signal ? ` (signal: ${signal})` : ''}`,
    );

    try {
      await this.pool.end();
    } catch (error) {
      this.logger.error(
        'Failed to close PostgreSQL connection pool cleanly',
        error instanceof Error ? error.stack : String(error),
      );
      throw error;
    }
  }
}
