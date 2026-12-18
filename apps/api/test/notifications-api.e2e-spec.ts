import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('GET /v1/notifications (e2e)', () => {
  let app: INestApplication<App>;
  let testDb: StartedPostgresTestDatabase;
  let previousDatabaseUrl: string | undefined;

  const customerId = `customer-${randomUUID()}`;
  const otherCustomerId = `customer-${randomUUID()}`;
  const firstId = randomUUID();
  const secondId = randomUUID();
  const thirdId = randomUUID();
  const otherId = randomUUID();

  let customerToken: string;
  let otherCustomerToken: string;
  let agentToken: string;
  let supportToken: string;
  let adminToken: string;

  const get = (
    url: string,
    token?: string,
    requestId?: string,
  ) => {
    const call = request(app.getHttpServer()).get(url);
    if (token !== undefined) call.set('Authorization', `Bearer ${token}`);
    if (requestId !== undefined) call.set('X-Request-Id', requestId);
    return call;
  };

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

    const tokens = app.get(TokenService);
    const issue = async (id: string, role: Role): Promise<string> =>
      (await tokens.issue(id, { claims: { role } })).accessToken;
    customerToken = await issue(customerId, Role.Customer);
    otherCustomerToken = await issue(otherCustomerId, Role.Customer);
    agentToken = await issue(`agent-${randomUUID()}`, Role.Agent);
    supportToken = await issue(`support-${randomUUID()}`, Role.Support);
    adminToken = await issue(`admin-${randomUUID()}`, Role.Admin);

    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role) VALUES ($1, 'customer'), ($2, 'customer')`,
      [customerId, otherCustomerId],
    );
    await testDb.pool.query(
      `INSERT INTO notifications.notifications
         (id, recipient_id, payment_id, event_type, message_id, template_code,
          channel, title, message, params, status, attempts, created_at, updated_at)
       VALUES
         ($1, $2, $3, 'payment.completed', $4, 'PAYMENT_COMPLETED_SMS',
          'sms', 'Payment completed', 'Payment one completed.', '{"reference":"PL-1"}',
          'sent', 1, '2026-12-07T09:00:00Z', '2026-12-07T09:00:00Z'),
         ($5, $2, NULL, 'payment.failed', $6, 'PAYMENT_FAILED_EMAIL',
          'email', 'Payment failed', 'Payment two failed.', '{"reference":"PL-2"}',
          'undelivered', 4, '2026-12-07T10:00:00Z', '2026-12-07T10:05:00Z'),
         ($7, $2, NULL, 'payment.refunded', NULL, 'PAYMENT_REFUNDED_PUSH',
          'push', 'Payment refunded', 'Payment three refunded.', '{"reference":"PL-3"}',
          'pending', 0, '2026-12-07T11:00:00Z', '2026-12-07T11:00:00Z'),
         ($8, $9, NULL, 'payment.completed', $10, 'PAYMENT_COMPLETED_SMS',
          'sms', 'Other notification', 'Other customer message.', '{}',
          'sent', 1, '2026-12-07T12:00:00Z', '2026-12-07T12:00:00Z')`,
      [
        firstId,
        customerId,
        randomUUID(),
        `payment-completed:${randomUUID()}`,
        secondId,
        `payment-failed:${randomUUID()}`,
        thirdId,
        otherId,
        otherCustomerId,
        `payment-completed:${randomUUID()}`,
      ],
    );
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

  it('requires the customer role and a valid token', async () => {
    await get('/v1/notifications').expect(401);
    await get('/v1/notifications', agentToken).expect(403);
    await get('/v1/notifications', supportToken).expect(403);
    await get('/v1/notifications', adminToken).expect(403);
  });

  it('lists only the caller notifications newest first with public fields and the request id header', async () => {
    const response = await get(
      '/v1/notifications',
      customerToken,
      'notifications-read-1',
    ).expect(200);

    expect(response.headers['x-request-id']).toBe('notifications-read-1');
    expect(response.body.pagination).toEqual({
      page: 1,
      limit: 20,
      totalItems: 3,
      totalPages: 1,
    });
    expect(
      (response.body.data as Array<{ id: string }>).map((item) => item.id),
    ).toEqual([thirdId, secondId, firstId]);
    expect(response.body.data[0]).toMatchObject({
      id: thirdId,
      type: 'push',
      title: 'Payment refunded',
      message: 'Payment three refunded.',
      status: 'pending',
      createdAt: '2026-12-07T11:00:00.000Z',
    });
    for (const item of response.body.data as Record<string, unknown>[]) {
      expect(Object.keys(item).sort()).toEqual([
        'createdAt',
        'id',
        'message',
        'status',
        'title',
        'type',
      ]);
    }

    const otherResponse = await get(
      '/v1/notifications',
      otherCustomerToken,
    ).expect(200);
    expect(otherResponse.body.data).toHaveLength(1);
    expect(otherResponse.body.data[0].id).toBe(otherId);
  });

  it('paginates deterministically and rejects invalid page or limit with 422', async () => {
    const pageOne = await get(
      '/v1/notifications?page=1&limit=2',
      customerToken,
    ).expect(200);
    expect(pageOne.body.data.map((item: { id: string }) => item.id)).toEqual([
      thirdId,
      secondId,
    ]);
    expect(pageOne.body.pagination).toEqual({
      page: 1,
      limit: 2,
      totalItems: 3,
      totalPages: 2,
    });

    const pageTwo = await get(
      '/v1/notifications?page=2&limit=2',
      customerToken,
    ).expect(200);
    expect(pageTwo.body.data.map((item: { id: string }) => item.id)).toEqual([
      firstId,
    ]);

    const emptyPage = await get(
      '/v1/notifications?page=3&limit=2',
      customerToken,
    ).expect(200);
    expect(emptyPage.body.data).toEqual([]);
    expect(emptyPage.body.pagination.totalItems).toBe(3);

    const invalidQueries = ['page=0', 'limit=0', 'limit=101', 'page=nope'];
    for (const [index, query] of invalidQueries.entries()) {
      const requestId = `notifications-invalid-${index}`;
      const response = await get(
        `/v1/notifications?${query}`,
        customerToken,
        requestId,
      ).expect(422);
      expect(response.headers['x-request-id']).toBe(requestId);
      expect(response.body).toMatchObject({
        statusCode: 422,
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        requestId,
        errors: expect.any(Array),
      });
    }
  });
});
