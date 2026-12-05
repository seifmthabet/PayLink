import { relative, resolve } from 'node:path';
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

  it('matches every module schema file with the configured glob', async () => {
    const { readdirSync } =
      await vi.importActual<typeof import('node:fs')>('node:fs');

    const apiDir = resolve(import.meta.dirname, '..');
    const modulesDir = resolve(apiDir, 'src/modules');
    const schemaFiles: string[] = [];

    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const entryPath = resolve(directory, entry.name);
        if (entry.isDirectory()) {
          walk(entryPath);
        } else if (entry.name.endsWith('.schema.ts')) {
          schemaFiles.push(relative(apiDir, entryPath).replaceAll('\\', '/'));
        }
      }
    };
    walk(modulesDir);

    expect(schemaFiles.length).toBeGreaterThan(0);

    // Keep this in sync with drizzle.config.ts: schema files live in
    // src/modules/<module>/infrastructure/(**/) *.schema.ts.
    const covered =
      /^src\/modules\/[^/]+\/infrastructure\/(?:.+\/)?[^/]+\.schema\.ts$/;
    expect(schemaFiles.filter((file) => !covered.test(file))).toEqual([]);
  });

  it('keeps exactly one base snapshot in the migrations folder', async () => {
    const { readdirSync, readFileSync } =
      await vi.importActual<typeof import('node:fs')>('node:fs');

    const drizzleDir = resolve(import.meta.dirname, '../drizzle');
    const baseSnapshots = readdirSync(drizzleDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => resolve(drizzleDir, entry.name, 'snapshot.json'))
      .filter(
        (snapshotPath) =>
          JSON.parse(readFileSync(snapshotPath, 'utf8')).type === 'base',
      );

    expect(baseSnapshots).toHaveLength(1);
  });
});
