import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'drizzle-kit';

if (!process.env.DATABASE_URL) {
  for (const envPath of [
    resolve(import.meta.dirname, '.env'),
    resolve(import.meta.dirname, '../../.env'),
  ]) {
    if (existsSync(envPath)) {
      process.loadEnvFile(envPath);
      break;
    }
  }
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/modules/*/infrastructure/**/*.schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
  verbose: true,
});
