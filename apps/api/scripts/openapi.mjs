import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const API_ROOT = resolve(__dirname, '..');
const OUTPUT_PATH = resolve(API_ROOT, '../../docs/openapi.json');

const HTTP_METHODS = new Set([
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
]);

function normalizeExpressPath(path) {
  return path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}

function collectRegisteredRoutes(app) {
  const instance = app.getHttpAdapter().getInstance();
  const stack = instance.router?.stack ?? instance._router?.stack ?? [];
  const routes = new Set();

  for (const layer of stack) {
    if (!layer.route) continue;
    const path = normalizeExpressPath(layer.route.path);
    for (const [method, enabled] of Object.entries(layer.route.methods ?? {})) {
      if (enabled) {
        routes.add(`${method.toUpperCase()} ${path}`);
      }
    }
  }

  return routes;
}

function assertSpecValid(document, registeredRoutes) {
  const seenOperationIds = new Set();
  const errors = [];

  for (const [path, pathItem] of Object.entries(document.paths ?? {})) {
    if (!pathItem || typeof pathItem !== 'object') continue;

    for (const [method, operation] of Object.entries(pathItem)) {
      if (!HTTP_METHODS.has(method)) continue;
      if (!operation || typeof operation !== 'object') continue;

      const routeKey = `${method.toUpperCase()} ${path}`;
      if (path !== '/docs-json' && !registeredRoutes.has(routeKey)) {
        errors.push(`Path "${routeKey}" does not map to a registered controller route.`);
      }

      const operationId = operation.operationId;
      if (typeof operationId !== 'string' || operationId.trim().length === 0) {
        errors.push(`Operation "${routeKey}" is missing an operationId.`);
      } else if (seenOperationIds.has(operationId)) {
        errors.push(`Duplicate operationId "${operationId}" on "${routeKey}".`);
      } else {
        seenOperationIds.add(operationId);
      }
    }
  }

  for (const routeKey of registeredRoutes) {
    const [method, path] = routeKey.split(' ', 2);
    const operation = document.paths?.[path]?.[method.toLowerCase()];
    if (!operation) {
      errors.push(`Registered controller route "${routeKey}" is missing from OpenAPI spec.`);
    }
  }

  if (errors.length > 0) {
    throw new Error(`OpenAPI validation failed:\n- ${errors.join('\n- ')}`);
  }
}

async function generateDocument() {
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL ??= 'postgres://postgres:dev@localhost:5432/paylink_test';
  process.env.JWT_SECRET ??= 'test-jwt-secret-0123456789abcdef0123456789abcdef';
  process.env.RABBITMQ_URL = '';

  const { Test } = await import('@nestjs/testing');
  const { AppModule } = await import(resolve(API_ROOT, 'dist/app.module.js'));
  const { createOpenApiDocument } = await import(
    resolve(API_ROOT, 'dist/common/swagger/swagger.js')
  );
  const { DATABASE_CONNECTION, DATABASE_POOL } = await import(
    resolve(API_ROOT, 'dist/database/index.js')
  );

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(DATABASE_POOL)
    .useValue({
      query: async () => ({ rows: [] }),
      end: async () => {},
      ended: true,
      ending: false,
    })
    .overrideProvider(DATABASE_CONNECTION)
    .useValue({})
    .compile();

  const app = moduleRef.createNestApplication();
  await app.init();

  try {
    const document = createOpenApiDocument(app);
    const registeredRoutes = collectRegisteredRoutes(app);
    assertSpecValid(document, registeredRoutes);
    return `${JSON.stringify(document, null, 2)}\n`;
  } finally {
    await app.close();
  }
}

const mode = process.argv[2];
if (mode !== '--write' && mode !== '--check') {
  console.error('Usage: node scripts/openapi.mjs <--write|--check>');
  process.exit(1);
}

const generated = await generateDocument();

if (mode === '--write') {
  await writeFile(OUTPUT_PATH, generated, 'utf8');
  console.log(`Wrote OpenAPI specification to ${OUTPUT_PATH}`);
} else {
  let current;
  try {
    current = await readFile(OUTPUT_PATH, 'utf8');
  } catch {
    console.error(`Missing OpenAPI specification at ${OUTPUT_PATH}. Run "pnpm --filter api openapi:generate".`);
    process.exit(1);
  }

  if (current !== generated) {
    console.error(
      `OpenAPI drift detected in ${OUTPUT_PATH}. Run "pnpm --filter api openapi:generate" and commit the updated artifact.`,
    );
    process.exit(1);
  }

  console.log(`OpenAPI specification is up to date (${OUTPUT_PATH}).`);
}
