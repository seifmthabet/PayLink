import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.spec.ts'],
    exclude: ['node_modules/**', 'dist/**', '_old/**'],
    testTimeout: 10_000,
  },
});
