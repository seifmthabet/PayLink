import { registerAs } from '@nestjs/config';

export interface DatabaseConfig {
  url: string;
  maxPoolSize: number;
  idleTimeoutMs: number;
  connectionTimeoutMs: number;
}

export const databaseConfig = registerAs(
  'database',
  (): DatabaseConfig => ({
    url: process.env.DATABASE_URL ?? '',
    maxPoolSize: 10,
    idleTimeoutMs: 30_000,
    connectionTimeoutMs: 10_000,
  }),
);
