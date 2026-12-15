import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('Wallet simulated card top-up (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    process.env.DATABASE_URL = testDb.connectionUri;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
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
      await testDb?.stop();
    }
  });

  it('lets an authenticated customer top up with a simulated card and reflects it in wallet balance and history', async () => {
    const unique = randomUUID().slice(0, 8);
    const registerRes = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        name: 'Card TopUp User',
        email: `card.${unique}@example.test`,
        phone: `+2010${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`,
        identifier: `card.${unique}`,
        password: 'correct horse battery',
      })
      .expect(201);

    const token = (registerRes.body as { accessToken: string }).accessToken;

    const topUpRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `card-key-${unique}`)
      .send({
        method: 'card',
        amount: '350.00',
        cardToken: 'tok_sim_4242',
      })
      .expect(201);

    expect(topUpRes.body).toMatchObject({
      amount: '350.00',
      method: 'card',
      currency: 'EGP',
      status: 'completed',
    });

    const replayRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `card-key-${unique}`)
      .send({
        method: 'card',
        amount: '350.00',
        cardToken: 'tok_sim_4242',
      })
      .expect(201);

    expect(replayRes.body.id).toBe(topUpRes.body.id);

    await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `card-key-${unique}`)
      .send({
        method: 'card',
        amount: '500.00',
      })
      .expect(409);

    const walletRes = await request(app.getHttpServer())
      .get('/v1/wallet')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(walletRes.body).toMatchObject({
      availableBalance: '350.00',
      heldBalance: '0.00',
      totalBalance: '350.00',
      currency: 'EGP',
    });

    const historyRes = await request(app.getHttpServer())
      .get('/v1/wallet/transactions')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(historyRes.body.data).toHaveLength(1);
    expect(historyRes.body.data[0]).toMatchObject({
      type: 'top_up',
      amount: '350.00',
      direction: 'credit',
      currency: 'EGP',
      reason: 'Simulated card wallet top-up',
    });
  });

  it('rejects unauthenticated card top-ups with 401', async () => {
    await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Idempotency-Key', 'anon-key')
      .send({
        method: 'card',
        amount: '100.00',
      })
      .expect(401);
  });
});
