import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import type {
  Envelope,
  EventPublisher,
  PaymentCompleted,
  PaymentFailed,
  PaymentUnknown,
} from '@repo/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { databaseConfig, rabbitmqConfig } from '../src/config/index.js';
import {
  DATABASE_CONNECTION,
  DatabaseModule,
  type Database,
} from '../src/database/index.js';
import { EVENT_PUBLISHER } from '../src/messaging/index.js';
import { NotificationsModule } from '../src/modules/notifications/index.js';
import {
  notificationAttempts,
  notifications,
} from '../src/modules/notifications/infrastructure/notifications.schema.js';
import { processedMessages } from '../src/modules/outbox/infrastructure/processed-messages.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 15_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result !== undefined) {
      return result;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

describe('Async payment notifications (PostgreSQL + RabbitMQ)', () => {
  let app: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let testBroker: StartedRabbitMqTestBroker | undefined;
  let db: Database;
  let publisher: EventPublisher;

  let previousDatabaseUrl: string | undefined;
  let previousRabbitMqUrl: string | undefined;
  let previousRetryDelayMs: string | undefined;
  let previousMaxRetryDelayMs: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousRabbitMqUrl = process.env.RABBITMQ_URL;
    previousRetryDelayMs = process.env.RABBITMQ_CONSUMER_RETRY_DELAY_MS;
    previousMaxRetryDelayMs = process.env.RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS;

    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.RABBITMQ_URL = testBroker.amqpUrl;
    process.env.RABBITMQ_CONSUMER_RETRY_DELAY_MS = '100';
    process.env.RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS = '200';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [databaseConfig, rabbitmqConfig],
          ignoreEnvFile: true,
        }),
        DatabaseModule,
        NotificationsModule,
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    db = app.get<Database>(DATABASE_CONNECTION);
    publisher = app.get<EventPublisher>(EVENT_PUBLISHER);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await Promise.all([testDb?.stop(), testBroker?.stop()]);
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
      if (previousRabbitMqUrl === undefined) {
        delete process.env.RABBITMQ_URL;
      } else {
        process.env.RABBITMQ_URL = previousRabbitMqUrl;
      }
      if (previousRetryDelayMs === undefined) {
        delete process.env.RABBITMQ_CONSUMER_RETRY_DELAY_MS;
      } else {
        process.env.RABBITMQ_CONSUMER_RETRY_DELAY_MS = previousRetryDelayMs;
      }
      if (previousMaxRetryDelayMs === undefined) {
        delete process.env.RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS;
      } else {
        process.env.RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS =
          previousMaxRetryDelayMs;
      }
    }
  });

  const loadNotifications = async (paymentId: string) => {
    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.paymentId, paymentId))
      .orderBy(asc(notifications.channel));

    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        attemptsList: await db
          .select()
          .from(notificationAttempts)
          .where(eq(notificationAttempts.notificationId, row.id))
          .orderBy(asc(notificationAttempts.attemptNumber)),
      })),
    );
  };

  const waitForSentNotifications = (paymentId: string) =>
    waitFor(async () => {
      const rows = await loadNotifications(paymentId);
      if (
        rows.length === 2 &&
        rows.every(
          (row) =>
            row.status === 'sent' &&
            row.attempts === 1 &&
            row.attemptsList.length === 1 &&
            row.attemptsList[0]?.status === 'sent',
        )
      ) {
        return rows;
      }
      return undefined;
    }, `sent notifications for ${paymentId}`);

  const waitForProcessedMessage = (messageId: string) =>
    waitFor(async () => {
      const rows = await db
        .select()
        .from(processedMessages)
        .where(
          and(
            eq(processedMessages.consumerName, 'payment-notification'),
            eq(processedMessages.messageId, messageId),
          ),
        );
      return rows.length === 1 ? rows : undefined;
    }, `processed message ${messageId}`);

  it('delivers SMS and push notifications for COMPLETED, FAILED, and UNKNOWN via the outbox/RabbitMQ pipeline', async () => {
    const completedId = randomUUID();
    const failedId = randomUUID();
    const unknownId = randomUUID();

    const completed: Envelope<PaymentCompleted> = {
      messageId: `payment-completed:${completedId}`,
      type: 'payment.completed',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        paymentId: completedId,
        reference: 'PAY-E2E-1',
        customerId: 'cust-e2e-1',
        total: '125.50',
        billerReference: 'BILL-1',
      },
    };
    const failed: Envelope<PaymentFailed> = {
      messageId: `payment-failed:${failedId}`,
      type: 'payment.failed',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        paymentId: failedId,
        reference: 'PAY-E2E-2',
        customerId: 'cust-e2e-2',
        total: '80.00',
        reason: 'Invalid meter number',
      },
    };
    const unknown: Envelope<PaymentUnknown> = {
      messageId: `payment-unknown:${unknownId}`,
      type: 'payment.unknown',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        paymentId: unknownId,
        reference: 'PAY-E2E-3',
        customerId: 'cust-e2e-3',
        total: '200.00',
        reason: 'BILLER_TIMEOUT',
      },
    };

    await Promise.all([
      publisher.publish(completed),
      publisher.publish(failed),
      publisher.publish(unknown),
    ]);

    const [completedRows, failedRows, unknownRows] = await Promise.all([
      waitForSentNotifications(completedId),
      waitForSentNotifications(failedId),
      waitForSentNotifications(unknownId),
    ]);

    const byChannel = (rows: typeof completedRows) => ({
      sms: rows.find((row) => row.channel === 'sms')!,
      push: rows.find((row) => row.channel === 'push')!,
    });

    const completedByChannel = byChannel(completedRows);
    expect(completedByChannel.sms).toMatchObject({
      templateCode: 'PAYMENT_COMPLETED_SMS',
      eventType: 'payment.completed',
      recipientId: 'cust-e2e-1',
    });
    expect(completedByChannel.sms.message).toContain('PAY-E2E-1');
    expect(completedByChannel.sms.message).toContain('Biller ref: BILL-1.');
    expect(completedByChannel.push.templateCode).toBe('PAYMENT_COMPLETED_PUSH');
    expect(
      completedByChannel.push.attemptsList[0]?.providerMessageId,
    ).toBeTruthy();

    const failedByChannel = byChannel(failedRows);
    expect(failedByChannel.sms).toMatchObject({
      templateCode: 'PAYMENT_FAILED_SMS',
      eventType: 'payment.failed',
    });
    expect(failedByChannel.sms.message).toContain(
      'Reason: Invalid meter number.',
    );
    expect(failedByChannel.push.templateCode).toBe('PAYMENT_FAILED_PUSH');

    const unknownByChannel = byChannel(unknownRows);
    expect(unknownByChannel.sms).toMatchObject({
      templateCode: 'PAYMENT_UNKNOWN_SMS',
      eventType: 'payment.unknown',
    });
    expect(unknownByChannel.sms.message).toContain('is being processed');
    expect(unknownByChannel.push).toMatchObject({
      templateCode: 'PAYMENT_UNKNOWN_PUSH',
      title: 'Payment Processing',
    });

    await waitForProcessedMessage(completed.messageId);
  });

  it('does not create or send duplicate notifications when the same message is delivered again', async () => {
    const paymentId = randomUUID();
    const envelope: Envelope<PaymentCompleted> = {
      messageId: `payment-completed:${paymentId}`,
      type: 'payment.completed',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        paymentId,
        reference: 'PAY-DUP-1',
        customerId: 'cust-dup-1',
        total: '55.00',
      },
    };

    await Promise.all([
      publisher.publish(envelope),
      publisher.publish(envelope),
    ]);
    await waitForSentNotifications(paymentId);
    await waitForProcessedMessage(envelope.messageId);

    await publisher.publish(envelope);
    await new Promise((resolveWait) => setTimeout(resolveWait, 300));

    const rows = await loadNotifications(paymentId);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.channel).sort()).toEqual(['push', 'sms']);
    for (const row of rows) {
      expect(row.attempts).toBe(1);
      expect(row.attemptsList).toHaveLength(1);
    }

    const processed = await waitForProcessedMessage(envelope.messageId);
    expect(processed).toHaveLength(1);
  });
});
