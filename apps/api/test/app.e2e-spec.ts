import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { setupSwagger } from './../src/common/swagger/swagger.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from './../src/database/database-connection.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('AppController (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let previousDatabaseUrl: string | undefined;
  let previousJwtSecret: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousJwtSecret = process.env.JWT_SECRET;
    testDb = await startPostgresTestDatabase();
    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.JWT_SECRET ??= randomBytes(32).toString('hex');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }

      if (previousJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = previousJwtSecret;
      }

      await testDb?.stop();
    }
  });

  it('/health (GET)', async () => {
    const res = await request(app!.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({
      status: 'healthy',
      timestamp: expect.any(String),
      checks: {
        database: 'up',
        rabbitmq: 'up',
      },
    });
  });

  it('/docs and /docs-json (GET)', async () => {
    await request(app!.getHttpServer()).get('/docs').expect(200);
    const res = await request(app!.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(res.body.info.title).toBe('PayLink API');
  });

  it('/docs and /docs-json (GET)', async () => {
    await request(app!.getHttpServer()).get('/docs').expect(200);
    const res = await request(app!.getHttpServer()).get('/docs-json').expect(200);
    expect(res.body.info.title).toBe('PayLink API');
  });

  it('executes queries through the NestJS DATABASE_CONNECTION provider', async () => {
    const db = app!.get<Database>(DATABASE_CONNECTION);
    const result = await db.execute<{ ok: number }>(sql`SELECT 1 AS ok`);

    expect(result.rows[0]).toEqual({ ok: 1 });
  });
});
