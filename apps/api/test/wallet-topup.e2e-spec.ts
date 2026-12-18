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
      status: 'completed',
      paymentReference: null,
      description: 'Simulated card wallet top-up',
    });
    expect(historyRes.body.data[0]).not.toHaveProperty('reason');
    expect(historyRes.body.data[0]).not.toHaveProperty('transactionId');
  });

  it('rejects invalid card top-up requests with 422 and leaves the wallet unchanged', async () => {
    const token = await registerCustomer('Invalid TopUp User');

    const zeroRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `invalid-zero-${randomUUID()}`)
      .send({ method: 'card', amount: '0.00' })
      .expect(422);
    expect(zeroRes.body).toMatchObject({
      code: 'LEDGER_ENTRY_AMOUNT_MUST_BE_NONZERO',
      statusCode: 422,
    });

    const negativeRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `invalid-negative-${randomUUID()}`)
      .send({ method: 'card', amount: '-10.00' })
      .expect(422);
    expect(negativeRes.body).toMatchObject({ statusCode: 422 });

    const precisionRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `invalid-precision-${randomUUID()}`)
      .send({ method: 'card', amount: '10.005' })
      .expect(422);
    expect(precisionRes.body).toMatchObject({ statusCode: 422 });

    const missingKeyRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .send({ method: 'card', amount: '25.00' })
      .expect(422);
    expect(missingKeyRes.body).toMatchObject({
      code: 'TOPUP_IDEMPOTENCY_KEY_REQUIRED',
      statusCode: 422,
    });

    const otherCustomerRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', `invalid-customer-${randomUUID()}`)
      .send({
        method: 'card',
        amount: '25.00',
        customerId: randomUUID(),
      })
      .expect(422);
    expect(otherCustomerRes.body).toMatchObject({
      code: 'TOPUP_CUSTOMER_NOT_ALLOWED_FOR_CARD',
      statusCode: 422,
    });

    const walletRes = await request(app.getHttpServer())
      .get('/v1/wallet')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(walletRes.body).toMatchObject({
      availableBalance: '0.00',
      totalBalance: '0.00',
    });
  });

  it('handles duplicate card top-ups idempotently and rejects same-key reuse with a different amount', async () => {
    const token = await registerCustomer('Duplicate TopUp User');
    const key = `duplicate-key-${randomUUID()}`;

    const firstRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ method: 'card', amount: '100.00' })
      .expect(201);
    const secondRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ method: 'card', amount: '100.00' })
      .expect(201);
    expect(secondRes.body.id).toBe(firstRes.body.id);

    const reuseRes = await request(app.getHttpServer())
      .post('/v1/wallet/top-ups')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ method: 'card', amount: '250.00' })
      .expect(409);
    expect(reuseRes.body).toMatchObject({
      code: 'TOPUP_IDEMPOTENCY_KEY_REUSED',
      statusCode: 409,
    });

    const walletRes = await request(app.getHttpServer())
      .get('/v1/wallet')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(walletRes.body).toMatchObject({
      availableBalance: '100.00',
      totalBalance: '100.00',
    });

    const historyRes = await request(app.getHttpServer())
      .get('/v1/wallet/transactions')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(historyRes.body.data).toHaveLength(1);
    expect(historyRes.body.data[0]).toMatchObject({
      type: 'top_up',
      amount: '100.00',
      status: 'completed',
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

  async function registerCustomer(name: string): Promise<string> {
    const unique = randomUUID().slice(0, 8);
    const res = await request(app.getHttpServer())
      .post('/v1/auth/register')
      .send({
        name,
        email: `card.${unique}@example.test`,
        phone: `+2010${String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')}`,
        identifier: `card.${unique}`,
        password: 'correct horse battery',
      })
      .expect(201);
    return (res.body as { accessToken: string }).accessToken;
  }
});
