import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { EXCHANGES, QUEUES, type Envelope, type PaymentCompleted } from '@repo/contracts';
import { DATABASE_CONNECTION, type Database } from '@repo/database';
import {
  SMS_NOTIFICATION_CHANNEL,
  StubSmsChannelAdapter,
  notificationAttempts,
  notifications as notificationsTable,
  SMS_STUB_ALWAYS_FAIL_CODE,
  type NotificationDeliveryResult,
  type NotificationWithAttemptsRecord,
  type SmsNotificationChannel,
  type SmsNotificationRequest,
} from '@repo/notifications';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { asc, eq } from 'drizzle-orm';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const RETRY_DELAYS = '100,200,300';
const WAIT_QUEUE_NAMES = [
  'notification.payment.wait.1.100',
  'notification.payment.wait.2.200',
  'notification.payment.wait.3.300',
];

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 20_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const result = await probe();
      if (result !== undefined) {
        return result;
      }
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  if (lastError instanceof Error) {
    throw new Error(`Timed out waiting for ${description}: ${lastError.message}`);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

function completedEnvelope(
  paymentId = randomUUID(),
  messageId = `payment-completed:${paymentId}`,
): Envelope<PaymentCompleted> {
  return {
    messageId,
    type: 'payment.completed',
    version: 1,
    occurredAt: new Date().toISOString(),
    payload: {
      paymentId,
      reference: 'PAY-E2E-72',
      customerId: `cust-${paymentId}`,
      total: '125.50',
      billerReference: 'BILL-72',
    },
  };
}

class ScriptedSmsChannel implements SmsNotificationChannel {
  readonly channel = 'sms' as const;
  readonly requests: SmsNotificationRequest[] = [];

  constructor(
    private readonly outcome: (
      request: SmsNotificationRequest,
      attempt: number,
    ) => NotificationDeliveryResult,
  ) {}

  async send(request: SmsNotificationRequest): Promise<NotificationDeliveryResult> {
    this.requests.push(request);
    const attempt = this.requests.filter(
      (entry) =>
        entry.metadata?.notificationId === request.metadata?.notificationId,
    ).length;
    return this.outcome(request, attempt);
  }
}

describe('notifications worker (PostgreSQL + RabbitMQ)', () => {
  const previousEnv: Record<string, string | undefined> = {};

  const setEnv = (key: string, value: string | undefined): void => {
    if (!(key in previousEnv)) {
      previousEnv[key] = process.env[key];
    }
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  };

  let testDb: StartedPostgresTestDatabase;
  let testBroker: StartedRabbitMqTestBroker;
  let db: Database;
  let publisherConnection: ChannelModel;
  let publisherChannel: Channel;
  let inspectorConnection: ChannelModel;
  let inspectorChannel: Channel;

  beforeAll(async () => {
    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../../api/drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('RABBITMQ_URL', testBroker.amqpUrl);
    setEnv('RABBITMQ_CONSUMER_RETRY_DELAY_MS', '100');
    setEnv('RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS', '200');
    setEnv('NOTIFICATIONS_PREFETCH', '2');
    setEnv('NOTIFICATIONS_RETRY_DELAYS_MS', RETRY_DELAYS);
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');

    db = testDb.db;
    publisherConnection = await connect(testBroker.amqpUrl);
    publisherChannel = await publisherConnection.createChannel();
    inspectorConnection = await connect(testBroker.amqpUrl);
    inspectorChannel = await inspectorConnection.createChannel();

    await testDb.pool.query(
      `DELETE FROM notifications.notification_attempts;
       DELETE FROM notifications.notifications;`,
    );
  });

  afterAll(async () => {
    try {
      await Promise.all([
        publisherConnection?.close().catch(() => undefined),
        inspectorConnection?.close().catch(() => undefined),
      ]);
    } finally {
      await Promise.all([testDb?.stop(), testBroker?.stop()]);
      for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  });

  async function createWorkerApp(overrides: {
    smsChannel?: SmsNotificationChannel;
  } = {}): Promise<INestApplication<App>> {
    let builder = Test.createTestingModule({ imports: [AppModule] });
    if (overrides.smsChannel) {
      builder = builder
        .overrideProvider(SMS_NOTIFICATION_CHANNEL)
        .useValue(overrides.smsChannel);
    }
    const moduleFixture: TestingModule = await builder.compile();
    const app = moduleFixture.createNestApplication<INestApplication<App>>();
    app.enableShutdownHooks();
    await app.init();
    return app;
  }

  const publishEnvelope = async (
    envelope: Envelope<unknown>,
  ): Promise<void> => {
    const content = Buffer.from(JSON.stringify(envelope), 'utf8');
    const published = publisherChannel.publish(
      EXCHANGES.events,
      envelope.type,
      content,
      {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
      },
    );
    if (!published) {
      await new Promise<void>((resolveDrain) =>
        publisherChannel.once('drain', resolveDrain),
      );
    }
  };

  const publishToQueue = async (
    queue: string,
    content: Buffer,
    headers: Record<string, unknown>,
  ): Promise<void> => {
    publisherChannel.sendToQueue(queue, content, {
      persistent: true,
      contentType: 'application/json',
      messageId: 'raw-message',
      headers,
    });
  };

  const loadNotifications = async (
    paymentId: string,
  ): Promise<NotificationWithAttemptsRecord[]> => {
    const rows = await db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.paymentId, paymentId))
      .orderBy(asc(notificationsTable.channel));

    return Promise.all(
      rows.map(async (row) => {
        const attempts = await db
          .select()
          .from(notificationAttempts)
          .where(eq(notificationAttempts.notificationId, row.id))
          .orderBy(asc(notificationAttempts.attemptNumber));
        return {
          id: row.id,
          recipientId: row.recipientId,
          paymentId: row.paymentId,
          eventType: row.eventType,
          messageId: row.messageId,
          templateCode: row.templateCode,
          channel: row.channel as NotificationWithAttemptsRecord['channel'],
          title: row.title,
          message: row.message,
          params: row.params as Record<string, unknown>,
          status: row.status as NotificationWithAttemptsRecord['status'],
          attempts: row.attempts,
          lastAttemptAt: row.lastAttemptAt,
          sentAt: row.sentAt,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          attemptsList: attempts.map((attempt) => ({
            id: attempt.id,
            notificationId: attempt.notificationId,
            attemptNumber: attempt.attemptNumber,
            channel: attempt.channel as NotificationWithAttemptsRecord['channel'],
            status: attempt.status as NotificationWithAttemptsRecord['attemptsList'][number]['status'],
            providerMessageId: attempt.providerMessageId,
            errorCode: attempt.errorCode,
            errorMessage: attempt.errorMessage,
            attemptedAt: attempt.attemptedAt,
          })),
        };
      }),
    );
  };

  const waitForNotifications = async (
    paymentId: string,
    predicate: (rows: NotificationWithAttemptsRecord[]) => boolean,
    description: string,
  ): Promise<NotificationWithAttemptsRecord[]> =>
    waitFor(async () => {
      const rows = await loadNotifications(paymentId);
      return predicate(rows) ? rows : undefined;
    }, description);

  const waitForQueueEmpty = async (queue: string): Promise<void> => {
    await waitFor(async () => {
      const result = await testBroker.container.exec([
        'rabbitmqctl',
        'list_queues',
        '-q',
        'name',
        'messages_ready',
        'messages_unacknowledged',
      ]);
      const line = result.output
        .split(/\r?\n/)
        .map((entry) => entry.trim())
        .find((entry) => entry.split(/\s+/)[0] === queue);
      if (!line) {
        return undefined;
      }
      const [, ready, unacked] = line.split(/\s+/);
      return Number(ready) === 0 && Number(unacked) === 0 ? true : undefined;
    }, `${queue} to be empty`);
  };

  const expectedWaitQueueArgs = (delayMs: number) => ({
    durable: true,
    arguments: {
      'x-message-ttl': delayMs,
      'x-dead-letter-exchange': '',
      'x-dead-letter-routing-key': QUEUES.notification,
    },
  });

  it('declares durable stage wait queues with exact TTL and dead-letter arguments', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      const queueNames = await waitFor(async () => {
        const result = await testBroker.container.exec([
          'rabbitmqctl',
          'list_queues',
          '-q',
          'name',
        ]);
        const names = result.output.split(/\s+/);
        return WAIT_QUEUE_NAMES.every((name) => names.includes(name))
          ? names
          : undefined;
      }, 'wait queue declarations');

      expect(queueNames).toEqual(
        expect.arrayContaining([...WAIT_QUEUE_NAMES, QUEUES.notification]),
      );

      for (const [index, name] of WAIT_QUEUE_NAMES.entries()) {
        const delayMs = [100, 200, 300][index]!;
        await expect(
          inspectorChannel.assertQueue(name, expectedWaitQueueArgs(delayMs)),
        ).resolves.toMatchObject({ queue: name });
      }
    } finally {
      await app.close();
    }
  }, 30_000);

  it('retries a retryable SMS failure three times through TTL wait queues and marks the notification undelivered after attempt 4', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'true');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      const envelope = completedEnvelope();
      const paymentId = envelope.payload.paymentId;

      await publishEnvelope(envelope);

      const rows = await waitForNotifications(
        paymentId,
        (current) =>
          current.length === 2 &&
          current.every(
            (row) =>
              (row.channel === 'push' &&
                row.status === 'sent' &&
                row.attempts === 1) ||
              (row.channel === 'sms' &&
                row.status === 'undelivered' &&
                row.attempts === 4),
          ),
        'retry exhaustion for SMS and sent push',
      );

      const sms = rows.find((row) => row.channel === 'sms')!;
      const push = rows.find((row) => row.channel === 'push')!;

      expect(push.attemptsList).toHaveLength(1);
      expect(push.attemptsList[0]).toMatchObject({
        attemptNumber: 1,
        status: 'sent',
      });
      expect(push.sentAt).toBeInstanceOf(Date);

      expect(sms.attemptsList).toHaveLength(4);
      expect(
        sms.attemptsList.map((attempt) => ({
          attemptNumber: attempt.attemptNumber,
          status: attempt.status,
          errorCode: attempt.errorCode,
          providerMessageId: attempt.providerMessageId,
        })),
      ).toEqual([
        {
          attemptNumber: 1,
          status: 'failed',
          errorCode: SMS_STUB_ALWAYS_FAIL_CODE,
          providerMessageId: null,
        },
        {
          attemptNumber: 2,
          status: 'failed',
          errorCode: SMS_STUB_ALWAYS_FAIL_CODE,
          providerMessageId: null,
        },
        {
          attemptNumber: 3,
          status: 'failed',
          errorCode: SMS_STUB_ALWAYS_FAIL_CODE,
          providerMessageId: null,
        },
        {
          attemptNumber: 4,
          status: 'failed',
          errorCode: SMS_STUB_ALWAYS_FAIL_CODE,
          providerMessageId: null,
        },
      ]);
      expect(sms.sentAt).toBeNull();

      const stub = app.get(StubSmsChannelAdapter);
      expect(
        stub
          .getRecordedAttempts()
          .filter(
            (entry) => entry.request.metadata?.notificationId === sms.id,
          ),
      ).toHaveLength(4);

      await Promise.all(
        [QUEUES.notification, ...WAIT_QUEUE_NAMES].map(waitForQueueEmpty),
      );

      // Wait beyond another delay and prove no fifth attempt or wait message occurs.
      await new Promise((resolveWait) => setTimeout(resolveWait, 500));
      const after = await loadNotifications(paymentId);
      expect(after.find((row) => row.channel === 'sms')?.attempts).toBe(4);
      await Promise.all(
        [QUEUES.notification, ...WAIT_QUEUE_NAMES].map(waitForQueueEmpty),
      );
    } finally {
      await app.close();
    }
  }, 30_000);

  it('marks retryable SMS failure as sent on retry 1 and does not schedule another retry', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const smsChannel = new ScriptedSmsChannel((request, attempt) => {
      if (attempt === 1) {
        return {
          status: 'failed',
          channel: 'sms',
          errorCode: 'SMS_TRANSIENT',
          errorMessage: 'Temporary provider outage',
          failedAt: new Date(),
          retryable: true,
        };
      }
      return {
        status: 'sent',
        channel: 'sms',
        providerMessageId: `scripted-sms-${request.metadata?.notificationId}`,
        deliveredAt: new Date(),
      };
    });
    const app = await createWorkerApp({ smsChannel });
    try {
      const envelope = completedEnvelope();
      const paymentId = envelope.payload.paymentId;
      await publishEnvelope(envelope);

      const rows = await waitForNotifications(
        paymentId,
        (current) =>
          current.length === 2 &&
          current.every(
            (row) =>
              row.channel === 'push'
                ? row.status === 'sent' && row.attempts === 1
                : row.status === 'sent' && row.attempts === 2,
          ),
        'SMS success on retry 1',
      );

      const sms = rows.find((row) => row.channel === 'sms')!;
      expect(sms.sentAt).toBeInstanceOf(Date);
      expect(sms.attemptsList.map((attempt) => attempt.status)).toEqual([
        'failed',
        'sent',
      ]);
      expect(sms.attemptsList[0]).toMatchObject({
        errorCode: 'SMS_TRANSIENT',
      });
      expect(sms.attemptsList[1]?.providerMessageId).toBe(
        `scripted-sms-${sms.id}`,
      );
      expect(smsChannel.requests).toHaveLength(2);
      expect(smsChannel.requests.map((request) => request.metadata)).toEqual([
        {
          notificationId: sms.id,
          attemptNumber: 1,
          idempotencyKey: `${sms.id}:1`,
        },
        {
          notificationId: sms.id,
          attemptNumber: 2,
          idempotencyKey: `${sms.id}:2`,
        },
      ]);

      await Promise.all(
        [QUEUES.notification, ...WAIT_QUEUE_NAMES].map(waitForQueueEmpty),
      );
    } finally {
      await app.close();
    }
  }, 30_000);

  it('marks a permanent SMS failure undelivered immediately without a wait message', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'true');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'permanent');
    const app = await createWorkerApp();
    try {
      const envelope = completedEnvelope();
      const paymentId = envelope.payload.paymentId;
      await publishEnvelope(envelope);

      const rows = await waitForNotifications(
        paymentId,
        (current) =>
          current.length === 2 &&
          current.some(
            (row) =>
              row.channel === 'sms' &&
              row.status === 'undelivered' &&
              row.attempts === 1,
          ) &&
          current.some(
            (row) =>
              row.channel === 'push' &&
              row.status === 'sent' &&
              row.attempts === 1,
          ),
        'permanent SMS failure',
      );

      const sms = rows.find((row) => row.channel === 'sms')!;
      expect(sms.attemptsList).toHaveLength(1);
      expect(sms.attemptsList[0]).toMatchObject({
        status: 'failed',
        errorCode: 'SMS_INVALID_RECIPIENT',
      });
      expect(sms.sentAt).toBeNull();

      const stub = app.get(StubSmsChannelAdapter);
      expect(
        stub
          .getRecordedAttempts()
          .filter(
            (entry) => entry.request.metadata?.notificationId === sms.id,
          ),
      ).toHaveLength(1);

      await Promise.all(
        [QUEUES.notification, ...WAIT_QUEUE_NAMES].map(waitForQueueEmpty),
      );
    } finally {
      await app.close();
    }
  }, 30_000);

  it('skips duplicate delivery before and after terminal sent state and keeps push successful', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      const envelope = completedEnvelope();
      const paymentId = envelope.payload.paymentId;

      await Promise.all([publishEnvelope(envelope), publishEnvelope(envelope)]);
      const rows = await waitForNotifications(
        paymentId,
        (current) =>
          current.length === 2 &&
          current.every(
            (row) => row.status === 'sent' && row.attempts === 1,
          ),
        'initial successful delivery',
      );
      expect(rows).toHaveLength(2);
      expect(rows.map((row) => row.channel).sort()).toEqual(['push', 'sms']);
      for (const row of rows) {
        expect(row.attemptsList).toHaveLength(1);
      }

      await publishEnvelope(envelope);
      await new Promise((resolveWait) => setTimeout(resolveWait, 300));

      const after = await loadNotifications(paymentId);
      expect(after).toHaveLength(2);
      for (const row of after) {
        expect(row.status).toBe('sent');
        expect(row.attempts).toBe(1);
        expect(row.attemptsList).toHaveLength(1);
      }

      const stub = app.get(StubSmsChannelAdapter);
      expect(
        stub
          .getRecordedAttempts()
          .filter(
            (entry) =>
              entry.request.metadata?.notificationId ===
              after.find((row) => row.channel === 'sms')?.id,
          ),
      ).toHaveLength(1);
    } finally {
      await app.close();
    }
  }, 30_000);

  it('rejects malformed messages and invalid retry headers to the DLQ without creating notifications or calling providers', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      await inspectorChannel.purgeQueue('notification.payment.dlq');
      const stub = app.get(StubSmsChannelAdapter);
      const attemptsBefore = stub.getRecordedAttempts().length;

      // Malformed envelope: body is not a valid enveloped event.
      publisherChannel.publish(
        EXCHANGES.events,
        'payment.completed',
        Buffer.from('{not-json', 'utf8'),
        { persistent: true, contentType: 'application/json' },
      );

      const envelope = completedEnvelope();
      await publishToQueue(
        QUEUES.notification,
        Buffer.from(JSON.stringify(envelope), 'utf8'),
        { 'x-notification-retry-count': 9 },
      );

      const deadLetters = await waitFor(async () => {
        const collected: Array<{ body: string; headers: Record<string, unknown> }> =
          [];
        let message = await inspectorChannel.get('notification.payment.dlq', {
          noAck: false,
        });
        while (message) {
          collected.push({
            body: message.content.toString('utf8'),
            headers: (message.properties.headers ?? {}) as Record<
              string,
              unknown
            >,
          });
          inspectorChannel.ack(message);
          message = await inspectorChannel.get('notification.payment.dlq', {
            noAck: false,
          });
        }
        return collected.length >= 2 ? collected : undefined;
      }, 'DLQ messages for malformed body and invalid retry header');

      expect(
        deadLetters.some((entry) => entry.body === '{not-json'),
      ).toBe(true);
      const invalidHeaderDeadLetter = deadLetters.find(
        (entry) =>
          (entry.headers['x-notification-retry-count'] as number | string) ===
          9,
      );
      expect(invalidHeaderDeadLetter).toBeDefined();
      expect(JSON.parse(invalidHeaderDeadLetter!.body)).toEqual(envelope);

      const rows = await loadNotifications(envelope.payload.paymentId);
      expect(rows).toEqual([]);
      expect(stub.getRecordedAttempts()).toHaveLength(attemptsBefore);
    } finally {
      await app.close();
    }
  }, 30_000);

  it('ignores a stale retry message after terminal sent state without calling providers or changing state', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      const envelope = completedEnvelope();
      const paymentId = envelope.payload.paymentId;
      await publishEnvelope(envelope);

      const sentRows = await waitForNotifications(
        paymentId,
        (current) =>
          current.length === 2 &&
          current.every(
            (row) => row.status === 'sent' && row.attempts === 1,
          ),
        'initial successful delivery before stale retry',
      );

      const stub = app.get(StubSmsChannelAdapter);
      const smsId = sentRows.find((row) => row.channel === 'sms')!.id;
      const recordedBefore = stub.getRecordedAttempts().length;

      await publishToQueue(
        QUEUES.notification,
        Buffer.from(JSON.stringify(envelope), 'utf8'),
        { 'x-notification-retry-count': 1 },
      );

      await waitFor(async () => {
        const result = await testBroker.container.exec([
          'rabbitmqctl',
          'list_queues',
          '-q',
          'name',
          'messages_ready',
          'messages_unacknowledged',
        ]);
        const line = result.output
          .split(/\r?\n/)
          .map((entry) => entry.trim())
          .find((entry) => entry.split(/\s+/)[0] === QUEUES.notification);
        if (!line) {
          return undefined;
        }
        const [, ready, unacked] = line.split(/\s+/);
        return Number(ready) === 0 && Number(unacked) === 0 ? true : undefined;
      }, 'stale retry message acknowledgement');

      const after = await loadNotifications(paymentId);
      expect(after).toHaveLength(2);
      for (const row of after) {
        expect(row.status).toBe('sent');
        expect(row.attempts).toBe(1);
        expect(row.attemptsList).toHaveLength(1);
      }
      expect(
        stub
          .getRecordedAttempts()
          .filter((entry) => entry.request.metadata?.notificationId === smsId),
      ).toHaveLength(1);
      expect(stub.getRecordedAttempts()).toHaveLength(recordedBefore);
    } finally {
      await app.close();
    }
  }, 30_000);

  it('reports dependency health on GET /health', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      const response = await request(app.getHttpServer()).get('/health');
      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        status: 'healthy',
        checks: { database: 'up', rabbitmq: 'up' },
      });
    } finally {
      await app.close();
    }
  }, 30_000);

  it('reconnects and resubscribes to notification.payment after the broker drops all connections', async () => {
    setEnv('NOTIFICATIONS_SMS_ALWAYS_FAIL', 'false');
    setEnv('NOTIFICATIONS_SMS_FAILURE_MODE', 'retryable');
    const app = await createWorkerApp();
    try {
      await waitFor(async () => {
        const info = await inspectorChannel.checkQueue(QUEUES.notification);
        return info.consumerCount === 1 ? true : undefined;
      }, 'initial consumer subscription');

      const result = await testBroker.container.exec([
        'rabbitmqctl',
        'close_all_connections',
        'notifications-worker-test',
      ]);
      expect(result.exitCode).toBe(0);

      await Promise.all([
        publisherConnection.close().catch(() => undefined),
        inspectorConnection.close().catch(() => undefined),
      ]);
      publisherConnection = await connect(testBroker.amqpUrl);
      publisherChannel = await publisherConnection.createChannel();
      inspectorConnection = await connect(testBroker.amqpUrl);
      inspectorChannel = await inspectorConnection.createChannel();

      await waitFor(async () => {
        const info = await inspectorChannel.checkQueue(QUEUES.notification);
        return info.consumerCount === 1 ? true : undefined;
      }, 'worker resubscription');

      const envelope = completedEnvelope();
      await publishEnvelope(envelope);
      const rows = await waitForNotifications(
        envelope.payload.paymentId,
        (current) =>
          current.length === 2 &&
          current.every(
            (row) => row.status === 'sent' && row.attempts === 1,
          ),
        'delivery after reconnect',
      );
      expect(rows).toHaveLength(2);
    } finally {
      await app.close();
    }
  }, 45_000);
});
