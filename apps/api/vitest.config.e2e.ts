import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    setupFiles: ['./test/setup-env.ts'],
    // Each spec starts real PostgreSQL and RabbitMQ containers. Bounding the
    // workers keeps the CPU and Docker load low enough for real-time timeout
    // assertions (for example the 10 s adapter timeout vs a 12 s response).
    maxWorkers: 4,
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
