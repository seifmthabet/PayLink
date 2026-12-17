import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  EXCHANGES,
  QUEUES,
  type Envelope,
  type EventPublisher,
  type JobScheduler,
  type PaymentCompleted,
} from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { setupSwagger } from './../src/common/swagger/swagger.js';
import { EVENT_PUBLISHER, JOB_SCHEDULER } from './../src/messaging/index.js';
import { RabbitMqEventPublisher } from './../src/messaging/rabbitmq-event-publisher.js';
import { RabbitMqJobScheduler } from './../src/messaging/rabbitmq-job-scheduler.js';
import {
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_QUEUES,
} from './../src/messaging/rabbitmq.topology.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const TEST_QUEUE = 'payment.requery.e2e-test';
const EVENTS_TEST_QUEUE = 'notification.payment.e2e-test';

describe('RabbitMQ Messaging (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let testBroker: StartedRabbitMqTestBroker | undefined;
  let verifierConnection: ChannelModel | undefined;
  let verifierChannel: Channel | undefined;

  let previousDatabaseUrl: string | undefined;
  let previousRabbitMqUrl: string | undefined;
  let previousJwtSecret: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousRabbitMqUrl = process.env.RABBITMQ_URL;
    previousJwtSecret = process.env.JWT_SECRET;

    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.RABBITMQ_URL = testBroker.amqpUrl;
    process.env.JWT_SECRET ??= randomBytes(32).toString('hex');

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    setupSwagger(app);
    await app.init();

    verifierConnection = await connect(testBroker.amqpUrl);
    verifierChannel = await verifierConnection.createChannel();
    await verifierChannel.assertQueue(TEST_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
        'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.requery,
      },
    });
    await verifierChannel.bindQueue(TEST_QUEUE, EXCHANGES.jobs, TEST_QUEUE);
    await verifierChannel.assertQueue(EVENTS_TEST_QUEUE, { durable: true });
    await verifierChannel.bindQueue(EVENTS_TEST_QUEUE, EXCHANGES.events, '#');
  });

  afterAll(async () => {
    try {
      await verifierChannel?.close();
    } finally {
      try {
        await verifierConnection?.close();
      } finally {
        try {
          await app?.close();
        } finally {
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

          if (previousJwtSecret === undefined) {
            delete process.env.JWT_SECRET;
          } else {
            process.env.JWT_SECRET = previousJwtSecret;
          }

          await Promise.all([testDb?.stop(), testBroker?.stop()]);
        }
      }
    }
  });

  it('creates required exchanges, queues, and DLQs automatically on startup', async () => {
    await expect(
      verifierChannel!.checkExchange(EXCHANGES.events),
    ).resolves.toBeDefined();
    await expect(
      verifierChannel!.checkExchange(EXCHANGES.jobs),
    ).resolves.toBeDefined();
    await expect(
      verifierChannel!.checkExchange(DEAD_LETTER_EXCHANGE),
    ).resolves.toBeDefined();

    await expect(
      verifierChannel!.checkQueue(QUEUES.notification),
    ).resolves.toBeDefined();
    await expect(
      verifierChannel!.checkQueue(QUEUES.requery),
    ).resolves.toBeDefined();
    await expect(
      verifierChannel!.checkQueue(DEAD_LETTER_QUEUES.notification),
    ).resolves.toBeDefined();
    await expect(
      verifierChannel!.checkQueue(DEAD_LETTER_QUEUES.requery),
    ).resolves.toBeDefined();
  });

  it('includes RabbitMQ status in /health', async () => {
    const response = await request(app!.getHttpServer())
      .get('/health')
      .expect(200);

    expect(response.body).toEqual({
      status: 'healthy',
      timestamp: expect.any(String),
      checks: {
        database: 'up',
        rabbitmq: 'up',
      },
    });
  });

  it('publishes events via RabbitMqEventPublisher to notification queue', async () => {
    const publisher = app!.get<EventPublisher>(EVENT_PUBLISHER);
    expect(publisher).toBeInstanceOf(RabbitMqEventPublisher);

    await verifierChannel!.purgeQueue(EVENTS_TEST_QUEUE);

    const envelope: Envelope<PaymentCompleted> = {
      messageId: 'evt-e2e-1',
      type: 'payment.completed',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: {
        paymentId: 'pay-e2e-1',
        reference: 'REF-E2E-1',
        customerId: 'cust-e2e-1',
        total: '252.50',
      },
    };

    const received = new Promise<Envelope<PaymentCompleted>>((resolve) => {
      void verifierChannel!.consume(EVENTS_TEST_QUEUE, (msg) => {
        if (!msg) {
          return;
        }
        verifierChannel!.ack(msg);
        resolve(
          JSON.parse(
            msg.content.toString('utf8'),
          ) as Envelope<PaymentCompleted>,
        );
      });
    });

    await publisher.publish(envelope);
    await expect(received).resolves.toEqual(envelope);
  });

  it('delivers delayed messages after a 2-second TTL using RabbitMQ', async () => {
    const scheduler = app!.get<JobScheduler>(JOB_SCHEDULER);
    expect(scheduler).toBeInstanceOf(RabbitMqJobScheduler);

    await verifierChannel!.purgeQueue(TEST_QUEUE);

    const job: Envelope<{ paymentId: string }> = {
      messageId: 'job-2s-ttl-1',
      type: 'payment.requery',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: { paymentId: 'pay-timeout-1' },
    };

    let consumerTag: string | undefined;
    const deliveryPromise = new Promise<{
      receivedAt: number;
      body: Envelope<{ paymentId: string }>;
      idempotencyKey: unknown;
    }>((resolve, reject) => {
      void verifierChannel!
        .consume(TEST_QUEUE, (msg) => {
          if (!msg) {
            return;
          }
          const receivedAt = Date.now();
          verifierChannel!.ack(msg);
          resolve({
            receivedAt,
            body: JSON.parse(msg.content.toString('utf8')) as Envelope<{
              paymentId: string;
            }>,
            idempotencyKey: msg.properties.headers?.['x-idempotency-key'],
          });
        })
        .then((res) => {
          consumerTag = res.consumerTag;
        })
        .catch(reject);
    });

    const sentAt = Date.now();
    await scheduler.schedule(TEST_QUEUE, job, {
      delayMs: 2000,
      idempotencyKey: 'requery-2s-key',
    });

    const delivered = await deliveryPromise;
    if (consumerTag) {
      await verifierChannel!.cancel(consumerTag);
    }

    const elapsedMs = delivered.receivedAt - sentAt;
    expect(elapsedMs).toBeGreaterThanOrEqual(1900);
    expect(delivered.body).toEqual(job);
    expect(delivered.idempotencyKey).toBe('requery-2s-key');
  });

  it('routes rejected messages to the Dead Letter Queue (DLQ)', async () => {
    const scheduler = app!.get<JobScheduler>(JOB_SCHEDULER);

    await verifierChannel!.purgeQueue(TEST_QUEUE);
    await verifierChannel!.purgeQueue(DEAD_LETTER_QUEUES.requery);

    const job: Envelope<{ paymentId: string }> = {
      messageId: 'job-dlq-1',
      type: 'payment.requery',
      version: 1,
      occurredAt: new Date().toISOString(),
      payload: { paymentId: 'pay-dlq-1' },
    };

    const dlqPromise = new Promise<Envelope<{ paymentId: string }>>(
      (resolve) => {
        void verifierChannel!.consume(DEAD_LETTER_QUEUES.requery, (msg) => {
          if (!msg) {
            return;
          }
          verifierChannel!.ack(msg);
          resolve(
            JSON.parse(msg.content.toString('utf8')) as Envelope<{
              paymentId: string;
            }>,
          );
        });
      },
    );

    const { consumerTag } = await verifierChannel!.consume(
      TEST_QUEUE,
      (msg) => {
        if (!msg) {
          return;
        }
        // Reject without requeue so RabbitMQ routes to payment.requery.dlq.
        verifierChannel!.nack(msg, false, false);
      },
    );

    await scheduler.schedule(TEST_QUEUE, job);
    await expect(dlqPromise).resolves.toEqual(job);
    await verifierChannel!.cancel(consumerTag);
  });
});
