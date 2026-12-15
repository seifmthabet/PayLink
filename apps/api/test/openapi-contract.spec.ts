import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { OpenAPIObject } from '@nestjs/swagger';

import { AppModule } from '../src/app.module.js';
import { createOpenApiDocument } from '../src/common/swagger/swagger.js';
import { DATABASE_CONNECTION, DATABASE_POOL } from '../src/database/index.js';

const OPENAPI_PATH = resolve(import.meta.dirname, '../../../docs/openapi.json');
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

function collectRegisteredRoutes(app: INestApplication): Set<string> {
  const instance = app.getHttpAdapter().getInstance() as {
    router?: {
      stack?: Array<{
        route?: { path: string; methods?: Record<string, boolean> };
      }>;
    };
  };
  const stack = instance.router?.stack ?? [];
  const routes = new Set<string>();

  for (const layer of stack) {
    if (!layer.route) continue;
    const normalizedPath = layer.route.path.replace(
      /:([A-Za-z0-9_]+)/g,
      '{$1}',
    );
    for (const [method, enabled] of Object.entries(layer.route.methods ?? {})) {
      if (enabled) {
        routes.add(`${method.toUpperCase()} ${normalizedPath}`);
      }
    }
  }

  return routes;
}

describe('OpenAPI specification contract', () => {
  let app: INestApplication;
  let document: OpenAPIObject;
  let registeredRoutes: Set<string>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DATABASE_POOL)
      .useValue({
        query: vi.fn().mockResolvedValue({ rows: [] }),
        end: vi.fn(),
        ended: true,
        ending: false,
      })
      .overrideProvider(DATABASE_CONNECTION)
      .useValue({})
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();

    document = createOpenApiDocument(app);
    registeredRoutes = collectRegisteredRoutes(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('resolves every documented path to a registered controller route and vice versa', () => {
    const documentedRoutes = new Set<string>();

    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!HTTP_METHODS.has(method) || !operation) continue;
        const routeKey = `${method.toUpperCase()} ${path}`;
        documentedRoutes.add(routeKey);
        if (path !== '/docs-json') {
          expect(registeredRoutes.has(routeKey)).toBe(true);
        }
      }
    }

    for (const routeKey of registeredRoutes) {
      expect(documentedRoutes.has(routeKey)).toBe(true);
    }
  });

  it('gives every operation a unique operationId', () => {
    const seen = new Set<string>();

    for (const [path, pathItem] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!HTTP_METHODS.has(method) || !operation) continue;
        const operationId = (operation as { operationId?: string }).operationId;
        expect(
          typeof operationId === 'string' && operationId.trim().length > 0,
          `Missing operationId for ${method.toUpperCase()} ${path}`,
        ).toBe(true);
        expect(seen.has(operationId!)).toBe(false);
        seen.add(operationId!);
      }
    }
  });

  it('matches the committed docs/openapi.json without drift', () => {
    const committed = readFileSync(OPENAPI_PATH, 'utf8');
    const generated = `${JSON.stringify(document, null, 2)}\n`;
    expect(committed).toBe(generated);
  });
});
