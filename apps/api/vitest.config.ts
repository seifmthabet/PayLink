import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
    setupFiles: ['./test/setup-env.ts'],
    coverage: {
      provider: 'v8',
      // Domain logic scope: domain and application layers of every feature
      // module. Infrastructure, HTTP controllers, config, generated files and
      // bootstrap code are excluded from the threshold.
      include: [
        'src/modules/**/domain/**/*.ts',
        'src/modules/**/application/**/*.ts',
      ],
      exclude: [
        '**/*.spec.ts',
        // Barrel re-exports and type-only declarations have no runtime logic.
        '**/index.ts',
        '**/*.types.ts',
        '**/*.port.ts',
        '**/auth-result.ts',
        '**/fee-quote.ts',
        '**/fee-strategy.ts',
        '**/payment-history-entry.ts',
        // Compatibility re-exports of @repo/notifications, whose logic is
        // tested in packages/notifications.
        '**/notification-templates.ts',
        '**/notification.types.ts',
        '**/payment-notification.service.ts',
      ],
      reporter: ['text', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      thresholds: {
        lines: 70,
        statements: 70,
        branches: 70,
        functions: 70,
      },
    },
  },
});
