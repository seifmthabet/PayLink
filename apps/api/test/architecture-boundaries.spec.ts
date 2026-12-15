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
 * Layers a given layer must never import from the same module.
 *
 * The allowed direction is `api -> application -> domain`, with
 * `infrastructure` implementing application ports and `domain` depending on
 * nothing. The Nest module at the module root is the only place that wires
 * adapters to ports.
 */
const FORBIDDEN_LAYER_IMPORTS: Record<string, readonly string[]> = {
  api: ['infrastructure'],
  application: ['api', 'infrastructure'],
  domain: ['api', 'application', 'infrastructure', 'interface'],
  infrastructure: ['api'],
};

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
          const targetPath = isRelativeSpecifier(specifier)
            ? resolve(dirname(filePath), specifier)
            : undefined;

          if (
            layer !== undefined &&
            layer !== 'infrastructure' &&
            targetPath !== undefined &&
            isInsideDirectory(targetPath, DATABASE_DIR)
          ) {
            violations.push(
              describeViolation(
                filePath,
                `${layer} layer must not import shared database infrastructure; keep database access in infrastructure repositories`,
              ),
            );
          }

          if (
            (layer === 'domain' || layer === 'api') &&
            targetPath !== undefined &&
            isInsideDirectory(targetPath, MESSAGING_DIR)
          ) {
            violations.push(
              describeViolation(
                filePath,
                `${layer} layer must not import shared messaging infrastructure`,
              ),
            );
          }

          if (layer !== undefined && targetPath !== undefined) {
            const targetLayer =
              moduleNameOf(targetPath) === moduleName
                ? layerOf(targetPath, moduleName)
                : undefined;
            const forbiddenTargets = FORBIDDEN_LAYER_IMPORTS[layer] ?? [];

            if (targetLayer && forbiddenTargets.includes(targetLayer)) {
              violations.push(
                describeViolation(
                  filePath,
                  `${layer} layer must not import ${targetLayer} layer module "${specifier}"`,
                ),
              );
            }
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
          }

          if (targetPath === undefined) {
            continue;
          }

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

  it('gives every feature module a public index that exports its Nest module', () => {
    if (!existsSync(MODULES_DIR)) {
      return;
    }

    const violations: string[] = [];
    const moduleNames = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    for (const moduleName of moduleNames) {
      const indexPath = join(MODULES_DIR, moduleName, 'index.ts');

      if (!existsSync(indexPath)) {
        violations.push(`${moduleName}: missing index.ts`);
        continue;
      }

      const source = readFileSync(indexPath, 'utf8');
      const exportsModule =
        /export\s*\{[^}]*\b\w+Module\b[^}]*\}\s*from\s*'\.\/[^']+\.module\.js'/.test(
          source,
        );

      if (!exportsModule) {
        violations.push(
          `${moduleName}: index.ts must re-export its Nest module from "./${moduleName}.module.js"`,
        );
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});

describe('database schema discovery boundaries', () => {
  it('keeps every Drizzle schema inside the configured glob', () => {
    const schemaFiles = listTypeScriptFiles(SRC_DIR).filter((filePath) =>
      filePath.endsWith('.schema.ts'),
    );
    const violations: string[] = [];

    for (const filePath of schemaFiles) {
      const moduleName = moduleNameOf(filePath);

      if (!moduleName) {
        violations.push(
          `${relative(SRC_DIR, filePath)}: schema files must live under src/modules/<feature>/infrastructure`,
        );
        continue;
      }

      const rel = relative(join(MODULES_DIR, moduleName), filePath);
      if (!rel.split(sep).includes('infrastructure')) {
        violations.push(
          `${relative(SRC_DIR, filePath)}: schema files must live under infrastructure/`,
        );
      }
    }

    const drizzleConfig = readFileSync(
      resolve(import.meta.dirname, '../drizzle.config.ts'),
      'utf8',
    );
    const schemaGlob = /schema:\s*'([^']+)'/.exec(drizzleConfig)?.[1];

    expect(schemaGlob).toBe('./src/modules/*/infrastructure/**/*.schema.ts');
    expect(violations, violations.join('\n')).toEqual([]);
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

  it('keeps shared database independent of feature modules', () => {
    const violations: string[] = [];

    for (const filePath of listTypeScriptFiles(DATABASE_DIR)) {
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
            `shared database infrastructure must not import feature module "${specifier}"`,
          ),
        );
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});

describe('shared audit module boundaries', () => {
  const AUDIT_DIR = join(MODULES_DIR, 'audit');

  it('keeps the Audit module independent of all other feature modules', () => {
    const violations: string[] = [];

    for (const filePath of listTypeScriptFiles(AUDIT_DIR)) {
      for (const specifier of importSpecifiers(filePath)) {
        if (!isRelativeSpecifier(specifier)) {
          continue;
        }

        const targetPath = resolve(dirname(filePath), specifier);
        if (!isInsideModules(targetPath)) {
          continue;
        }

        const targetModule = moduleNameOf(targetPath);
        if (targetModule && targetModule !== 'audit') {
          violations.push(
            describeViolation(
              filePath,
              `audit module must not import feature module "${targetModule}" (found "${specifier}")`,
            ),
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('prevents duplicate module-local audit tables outside audit/', () => {
    const schemaFiles = listTypeScriptFiles(MODULES_DIR).filter(
      (filePath) =>
        filePath.endsWith('.schema.ts') && !isInsideDirectory(filePath, AUDIT_DIR),
    );
    const violations: string[] = [];

    for (const filePath of schemaFiles) {
      const source = readFileSync(filePath, 'utf8');
      if (/\.table\(\s*['"]audit_(?:log|events)['"]/.test(source)) {
        violations.push(
          describeViolation(
            filePath,
            'feature modules must use shared audit.audit_log via AuditModule instead of creating separate audit tables',
          ),
        );
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});

describe('biller provider ownership boundaries', () => {
  const PROVIDER_TOKENS = /\b(?:TOPUPNET|ELECTROCO|AQUACO|NETCO)\b/i;

  it('keeps provider tokens out of feature modules other than biller-integration', () => {
    if (!existsSync(MODULES_DIR)) {
      return;
    }

    const moduleNames = readdirSync(MODULES_DIR, { withFileTypes: true })
      .filter(
        (entry) => entry.isDirectory() && entry.name !== 'biller-integration',
      )
      .map((entry) => entry.name);

    const violations: string[] = [];

    for (const moduleName of moduleNames) {
      const files = listTypeScriptFiles(join(MODULES_DIR, moduleName)).filter(
        (filePath) => !filePath.endsWith('.spec.ts'),
      );

      for (const filePath of files) {
        const source = readFileSync(filePath, 'utf8');
        const match = PROVIDER_TOKENS.exec(source);
        if (match) {
          violations.push(
            describeViolation(
              filePath,
              `provider token "${match[0]}" belongs only in biller-integration/`,
            ),
          );
        }
      }
    }

    expect(violations, violations.join('\n')).toEqual([]);
  });
});
