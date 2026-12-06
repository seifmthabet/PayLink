import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const SRC_DIR = resolve(import.meta.dirname, '../src');
const MODULES_DIR = join(SRC_DIR, 'modules');
const MESSAGING_DIR = join(SRC_DIR, 'messaging');
const MESSAGING_PUBLIC_ENTRY = join(MESSAGING_DIR, 'index.js');
const DATABASE_DIR = join(SRC_DIR, 'database');
const DATABASE_PUBLIC_ENTRY = join(DATABASE_DIR, 'index.js');

/** Top-level folders that may own infrastructure modules without being feature modules. */
const NON_FEATURE_TOP_LEVEL_DIRS = new Set([
  'common',
  'config',
  'database',
  'messaging',
]);

const FORBIDDEN_DOMAIN_PACKAGES = [
  '@nestjs/',
  'drizzle-orm',
  'pg',
  'amqplib',
  'axios',
];

const OUTWARD_LAYERS = ['api', 'application', 'infrastructure', 'interface'];

/**
 * Matches static imports, side-effect imports, re-exports and dynamic imports.
 */
const IMPORT_SPECIFIER =
  /(?:from\s+|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/g;

function listTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);

    if (entry.isDirectory()) {
      return listTypeScriptFiles(entryPath);
    }

    return entry.name.endsWith('.ts') ? [entryPath] : [];
  });
}

function importSpecifiers(filePath: string): string[] {
  const source = readFileSync(filePath, 'utf8');
  return [...source.matchAll(IMPORT_SPECIFIER)].map((match) => match[2]);
}

function isRelativeSpecifier(specifier: string): boolean {
  return specifier.startsWith('.');
}

function isInsideModules(targetPath: string): boolean {
  const rel = relative(MODULES_DIR, targetPath);
  return rel.length > 0 && !rel.startsWith('..') && !rel.startsWith(sep);
}

function isInsideDirectory(targetPath: string, directory: string): boolean {
  const rel = relative(directory, targetPath);
  return rel.length > 0 && !rel.startsWith('..') && !rel.startsWith(sep);
}

function moduleNameOf(filePath: string): string | undefined {
  const rel = relative(MODULES_DIR, filePath);
  if (!rel || rel.startsWith('..') || rel.startsWith(sep)) {
    return undefined;
  }

  const [moduleName] = rel.split(sep);
  return moduleName;
}

function layerOf(filePath: string, moduleName: string): string | undefined {
  const rel = relative(join(MODULES_DIR, moduleName), filePath);
  if (!rel || rel.startsWith('..') || rel.startsWith(sep)) {
    return undefined;
  }

  const parts = rel.split(sep);
  return parts.find((part) => OUTWARD_LAYERS.includes(part));
}

function describeViolation(filePath: string, message: string): string {
  return `${relative(SRC_DIR, filePath)}: ${message}`;
}

/**
 * Guards the hexagonal module contract:
 *
 * - `domain/` never depends on frameworks, database/HTTP drivers, or outward layers.
 * - A module never reaches into another module's internals; cross-module imports
 *   go through `<module>/index.js`.
 */
describe('hexagonal module boundaries', () => {
  it('keeps domain layers framework-free and cross-module imports on public index files', () => {
    if (!existsSync(MODULES_DIR)) {
      return;
    }

    const moduleNames = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    const violations: string[] = [];

    for (const moduleName of moduleNames) {
      const moduleDir = join(MODULES_DIR, moduleName);
      const files = listTypeScriptFiles(moduleDir);

      for (const filePath of files) {
        const layer = layerOf(filePath, moduleName);
        const source = readFileSync(filePath, 'utf8');

        if (
          layer === 'infrastructure' &&
          /import\s*\{[^}]*\b\w*Exception\b[^}]*\}\s*from\s*'@nestjs\/common'/.test(
            source,
          )
        ) {
          violations.push(
            describeViolation(
              filePath,
              'infrastructure adapters must throw domain errors, not Nest HTTP exceptions',
            ),
          );
        }

        for (const specifier of importSpecifiers(filePath)) {
          if (
            layer !== undefined &&
            layer !== 'infrastructure' &&
            specifier.includes('database-connection')
          ) {
            violations.push(
              describeViolation(
                filePath,
                `${layer} layer must not inject DATABASE_CONNECTION; keep database access in infrastructure repositories`,
              ),
            );
          }

          if (layer === 'domain') {
            const forbiddenPackage = FORBIDDEN_DOMAIN_PACKAGES.find((name) =>
              specifier.startsWith(name),
            );

            if (forbiddenPackage) {
              violations.push(
                describeViolation(
                  filePath,
                  `domain layer must not import "${forbiddenPackage}" (found "${specifier}")`,
                ),
              );
            }
          }

          if (layer === 'application') {
            const forbiddenPackage = FORBIDDEN_DOMAIN_PACKAGES.find((name) =>
              specifier.startsWith(name),
            );

            if (forbiddenPackage) {
              violations.push(
                describeViolation(
                  filePath,
                  `application layer must not import "${forbiddenPackage}" (found "${specifier}")`,
                ),
              );
            }

            if (
              specifier.startsWith('infrastructure/') ||
              specifier.includes('/infrastructure/')
            ) {
              violations.push(
                describeViolation(
                  filePath,
                  `application layer must not import infrastructure "${specifier}"`,
                ),
              );
            }
          }

          if (!isRelativeSpecifier(specifier)) {
            continue;
          }

          const targetPath = resolve(dirname(filePath), specifier);
          if (!isInsideModules(targetPath)) {
            continue;
          }

          const targetModule = moduleNameOf(targetPath);
          if (!targetModule) {
            continue;
          }

          if (targetModule !== moduleName) {
            const publicEntrypoint = join(
              MODULES_DIR,
              targetModule,
              'index.js',
            );

            if (targetPath !== publicEntrypoint) {
              violations.push(
                describeViolation(
                  filePath,
                  `cross-module import "${specifier}" must target "${targetModule}/index.js"`,
                ),
              );
            }
            continue;
          }

          if (layer === 'domain') {
            const targetLayer = layerOf(targetPath, moduleName);
            if (targetLayer && OUTWARD_LAYERS.includes(targetLayer)) {
              violations.push(
                describeViolation(
                  filePath,
                  `domain layer must not import ${targetLayer} layer module "${specifier}"`,
                ),
              );
            }
          }
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('keeps every feature module under src/modules', () => {
    const misplaced = readdirSync(SRC_DIR, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          !NON_FEATURE_TOP_LEVEL_DIRS.has(entry.name) &&
          entry.name !== 'modules',
      )
      .filter((entry) =>
        listTypeScriptFiles(join(SRC_DIR, entry.name)).some((filePath) =>
          filePath.endsWith('.module.ts'),
        ),
      )
      .map((entry) => entry.name);

    expect(
      misplaced,
      `move these feature modules into src/modules: ${misplaced.join(', ')}`,
    ).toEqual([]);
  });
});

describe('shared messaging infrastructure boundaries', () => {
  it('exposes a public index and keeps consumers on it', () => {
    expect(existsSync(join(MESSAGING_DIR, 'index.ts'))).toBe(true);

    const violations: string[] = [];
    const files = listTypeScriptFiles(SRC_DIR).filter(
      (filePath) => !isInsideDirectory(filePath, MESSAGING_DIR),
    );

    for (const filePath of files) {
      for (const specifier of importSpecifiers(filePath)) {
        if (!isRelativeSpecifier(specifier)) {
          continue;
        }

        const targetPath = resolve(dirname(filePath), specifier);
        if (!isInsideDirectory(targetPath, MESSAGING_DIR)) {
          continue;
        }

        if (targetPath !== MESSAGING_PUBLIC_ENTRY) {
          violations.push(
            describeViolation(
              filePath,
              `shared messaging imports must target "messaging/index.js" (found "${specifier}")`,
            ),
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('keeps shared messaging independent of feature modules', () => {
    const violations: string[] = [];

    for (const filePath of listTypeScriptFiles(MESSAGING_DIR)) {
      for (const specifier of importSpecifiers(filePath)) {
        if (!isRelativeSpecifier(specifier)) {
          continue;
        }

        const targetPath = resolve(dirname(filePath), specifier);
        if (!isInsideModules(targetPath)) {
          continue;
        }

        violations.push(
          describeViolation(
            filePath,
            `shared messaging infrastructure must not import feature module "${specifier}"`,
          ),
        );
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});

describe('composition root boundaries', () => {
  it('imports feature modules through their public index files', () => {
    const violations: string[] = [];
    const files = listTypeScriptFiles(SRC_DIR).filter(
      (filePath) => !isInsideModules(filePath),
    );

    for (const filePath of files) {
      for (const specifier of importSpecifiers(filePath)) {
        if (!isRelativeSpecifier(specifier)) {
          continue;
        }

        const targetPath = resolve(dirname(filePath), specifier);
        if (!isInsideModules(targetPath)) {
          continue;
        }

        const targetModule = moduleNameOf(targetPath);
        if (!targetModule) {
          continue;
        }

        const publicEntrypoint = join(MODULES_DIR, targetModule, 'index.js');
        if (targetPath !== publicEntrypoint) {
          violations.push(
            describeViolation(
              filePath,
              `imports into module "${targetModule}" must target "${targetModule}/index.js" (found "${specifier}")`,
            ),
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});

describe('shared database infrastructure boundaries', () => {
  it('exposes a public index and keeps consumers on it', () => {
    expect(existsSync(join(DATABASE_DIR, 'index.ts'))).toBe(true);

    const violations: string[] = [];
    const files = listTypeScriptFiles(SRC_DIR).filter(
      (filePath) => !isInsideDirectory(filePath, DATABASE_DIR),
    );

    for (const filePath of files) {
      for (const specifier of importSpecifiers(filePath)) {
        if (!isRelativeSpecifier(specifier)) {
          continue;
        }

        const targetPath = resolve(dirname(filePath), specifier);
        if (!isInsideDirectory(targetPath, DATABASE_DIR)) {
          continue;
        }

        if (targetPath !== DATABASE_PUBLIC_ENTRY) {
          violations.push(
            describeViolation(
              filePath,
              `shared database imports must target "database/index.js" (found "${specifier}")`,
            ),
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});
