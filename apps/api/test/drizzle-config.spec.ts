import { resolve } from 'node:path';
import { vi } from 'vitest';

const fsMocks = vi.hoisted(() => ({
  existsSync: vi.fn<(path: string) => boolean>(),
}));

vi.mock('node:fs', () => ({
  existsSync: fsMocks.existsSync,
}));

describe('drizzle.config.ts', () => {
  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalCwd = process.cwd();

  afterEach(() => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    vi.resetModules();

    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
  });

  it('resolves .env relative to drizzle.config.ts regardless of working directory', async () => {
    delete process.env.DATABASE_URL;
    vi.resetModules();

    const apiDir = resolve(import.meta.dirname, '..');
    const repoRootDir = resolve(apiDir, '../..');
    const apiEnvPath = resolve(apiDir, '.env');
    const rootEnvPath = resolve(repoRootDir, '.env');

    fsMocks.existsSync.mockImplementation((path) => path === rootEnvPath);
    const loadEnvSpy = vi
      .spyOn(process, 'loadEnvFile')
      .mockImplementation(() => {
        process.env.DATABASE_URL =
          'postgres://postgres:dev@localhost:5432/paylink';
      });

    // Change cwd to the monorepo root before importing drizzle.config.ts.
    process.chdir(repoRootDir);
    const { default: config } = await import('../drizzle.config.js');

    expect(fsMocks.existsSync).toHaveBeenNthCalledWith(1, apiEnvPath);
    expect(fsMocks.existsSync).toHaveBeenNthCalledWith(2, rootEnvPath);
    expect(loadEnvSpy).toHaveBeenCalledWith(rootEnvPath);
    expect(config).toMatchObject({
      dialect: 'postgresql',
      schema: './src/modules/*/infrastructure/**/*.schema.ts',
      out: './drizzle',
      dbCredentials: {
        url: 'postgres://postgres:dev@localhost:5432/paylink',
      },
    });
  });
});
