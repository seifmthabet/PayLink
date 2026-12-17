import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  EXCHANGES,
  type Envelope,
  type PaymentCompleted,
} from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { and, eq } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditTransactionFactory,
} from '../src/modules/audit/index.js';
import { auditLog } from '../src/modules/audit/infrastructure/audit.schema.js';
import { DATABASE_CONNECTION, type Database } from '../src/database/index.js';
import {
  MESSAGE_CONSUMER,
  type MessageConsumer,
} from '../src/messaging/index.js';
import {
  DEAD_LETTER_EXCHANGE,
  DEAD_LETTER_QUEUES,
} from '../src/messaging/rabbitmq.topology.js';
import {
  PROCESSED_MESSAGE_STORE,
  type ProcessedMessageStore,
} from '../src/modules/outbox/index.js';
import { processedMessages } from '../src/modules/outbox/infrastructure/processed-messages.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const CONSUMER_TEST_QUEUE = 'notification.payment.consumer-test';

function createPaymentEnvelope(
  messageId = `evt-${randomUUID()}`,
): Envelope<PaymentCompleted> {
  return {
    messageId,
    type: 'payment.completed',
    version: 1,
    occurredAt: new Date().toISOString(),
    payload: {
      paymentId: `pay-${randomUUID()}`,
      reference: `REF-${randomUUID().slice(0, 8)}`,
      customerId: `cust-${randomUUID().slice(0, 8)}`,
      total: '125.50',
    },
  };
}

async function waitFor<T>(
  predicate: () => Promise<T | undefined> | T | undefined,
  timeoutMs = 10_000,
  intervalMs = 50,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await predicate();
    if (value !== undefined) {
      return value;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting after ${timeoutMs}ms`);
}

describe('Idempotent RabbitMQ Consumers (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let testBroker: StartedRabbitMqTestBroker | undefined;
  let verifierConnection: ChannelModel | undefined;
  let verifierChannel: Channel | undefined;
  let db: Database;
  let consumer: MessageConsumer;
  let processedStore: ProcessedMessageStore;
  let auditTxFactory: AuditTransactionFactory;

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
    await app.init();

    db = app.get<Database>(DATABASE_CONNECTION);
    consumer = app.get<MessageConsumer>(MESSAGE_CONSUMER);
    processedStore = app.get<ProcessedMessageStore>(PROCESSED_MESSAGE_STORE);
    auditTxFactory = app.get<AuditTransactionFactory>(AUDIT_TRANSACTION_FACTORY);

    verifierConnection = await connect(testBroker.amqpUrl);
    verifierChannel = await verifierConnection.createChannel();
    await verifierChannel.assertQueue(CONSUMER_TEST_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': DEAD_LETTER_EXCHANGE,
        'x-dead-letter-routing-key': DEAD_LETTER_QUEUES.notification,
      },
    });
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

  it('skips duplicate deliveries for the same (consumer_name, message_id) and executes business writes once', async () => {
    await verifierChannel!.purgeQueue(CONSUMER_TEST_QUEUE);

    const envelope = createPaymentEnvelope(`evt-dup-${randomUUID()}`);
    const consumerName = `e2e-dup-consumer-${randomUUID().slice(0, 8)}`;
    let executions = 0;

    const subscription = await consumer.consume<PaymentCompleted>(
      {
        queue: CONSUMER_TEST_QUEUE,
        consumerName,
        deduplicationStore: processedStore,
        prefetch: 2,
      },
      async (msg, ctx) => {
        executions += 1;
        await auditTxFactory.forTransaction(ctx.transaction).record({
          actorId: consumerName,
          action: 'PAYMENT_NOTIFIED',
          entityType: 'PAYMENT',
          entityId: msg.payload.paymentId,
          details: { messageId: msg.messageId },
        });
      },
    );

    try {
      const payload = Buffer.from(JSON.stringify(envelope), 'utf8');
      verifierChannel!.sendToQueue(CONSUMER_TEST_QUEUE, payload, {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
      });
      verifierChannel!.sendToQueue(CONSUMER_TEST_QUEUE, payload, {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
      });

      await waitFor(async () => {
        const info = await verifierChannel!.checkQueue(CONSUMER_TEST_QUEUE);
        const rows = await db
          .select()
          .from(processedMessages)
          .where(
            and(
              eq(processedMessages.consumerName, consumerName),
              eq(processedMessages.messageId, envelope.messageId),
            ),
          );
        return info.messageCount === 0 && rows.length === 1 ? rows : undefined;
      });

      // Allow any second in-flight delivery to complete and be acked.
      await new Promise((r) => setTimeout(r, 200));

      expect(executions).toBe(1);

      const auditRows = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, envelope.payload.paymentId));
      expect(auditRows).toHaveLength(1);

      const queueState = await verifierChannel!.checkQueue(CONSUMER_TEST_QUEUE);
      expect(queueState.messageCount).toBe(0);
    } finally {
      await subscription.cancel();
    }
  });

  it('allows distinct consumers to process the same messageId independently and handles concurrent DB claims safely', async () => {
    const sharedMessageId = `evt-shared-${randomUUID()}`;
    const consumerA = `consumer-a-${randomUUID().slice(0, 6)}`;
    const consumerB = `consumer-b-${randomUUID().slice(0, 6)}`;
    let countA = 0;
    let countB = 0;

    // Concurrent calls for the same (consumerA, sharedMessageId): only one executes work.
    const resultsA = await Promise.all([
      processedStore.processOnce(
        {
          consumerName: consumerA,
          messageId: sharedMessageId,
          eventType: 'payment.completed',
        },
        async () => {
          countA += 1;
          await new Promise((r) => setTimeout(r, 50));
          return 'first';
        },
      ),
      processedStore.processOnce(
        {
          consumerName: consumerA,
          messageId: sharedMessageId,
          eventType: 'payment.completed',
        },
        async () => {
          countA += 1;
          return 'second';
        },
      ),
    ]);

    expect(countA).toBe(1);
    expect(resultsA.filter((r) => r.status === 'processed')).toHaveLength(1);
    expect(resultsA.filter((r) => r.status === 'duplicate')).toHaveLength(1);

    // Distinct consumerB with the same messageId must still process once.
    const resultB = await processedStore.processOnce(
      {
        consumerName: consumerB,
        messageId: sharedMessageId,
        eventType: 'payment.completed',
      },
      async () => {
        countB += 1;
        return 'b-ok';
      },
    );

    expect(countB).toBe(1);
    expect(resultB).toEqual({ status: 'processed', result: 'b-ok' });
  });

  it('rolls back processed_messages when the transaction fails so redelivery/retry can succeed', async () => {
    const testQueue = `payment.requery.test.${randomUUID().slice(0, 8)}`;
    await verifierChannel!.assertQueue(testQueue, { durable: true });
    await verifierChannel!.bindQueue(testQueue, EXCHANGES.jobs, testQueue);

    const envelope = createPaymentEnvelope(`evt-rollback-${randomUUID()}`);
    const consumerName = `e2e-retry-consumer-${randomUUID().slice(0, 8)}`;
    let attempts = 0;

    const subscription = await consumer.consume<PaymentCompleted>(
      {
        queue: testQueue,
        consumerName,
        deduplicationStore: processedStore,
        maxRetries: 2,
        retryDelayMs: 250,
        maxRetryDelayMs: 500,
      },
      async (msg, ctx) => {
        attempts += 1;
        await auditTxFactory.forTransaction(ctx.transaction).record({
          actorId: consumerName,
          action: 'REQUERY_ATTEMPT',
          entityType: 'PAYMENT',
          entityId: msg.payload.paymentId,
        });

        if (attempts === 1) {
          throw new Error('Simulated transient failure before commit');
        }
      },
    );

    try {
      verifierChannel!.publish(
        EXCHANGES.jobs,
        testQueue,
        Buffer.from(JSON.stringify(envelope), 'utf8'),
        { persistent: true, contentType: 'application/json' },
      );

      await waitFor(async () => {
        const rows = await db
          .select()
          .from(processedMessages)
          .where(
            and(
              eq(processedMessages.consumerName, consumerName),
              eq(processedMessages.messageId, envelope.messageId),
            ),
          );
        return rows.length === 1 ? rows : undefined;
      });

      expect(attempts).toBe(2);
      const auditRows = await db
        .select()
        .from(auditLog)
        .where(eq(auditLog.entityId, envelope.payload.paymentId));
      // First attempt's insert rolled back; only the second attempt committed.
      expect(auditRows).toHaveLength(1);
    } finally {
      await subscription.cancel();
    }
  });

  it('routes malformed poison messages immediately to DLQ and exhausted retries to DLQ', async () => {
    await verifierChannel!.purgeQueue(CONSUMER_TEST_QUEUE);
    await verifierChannel!.purgeQueue(DEAD_LETTER_QUEUES.notification);

    const consumerName = `e2e-dlq-consumer-${randomUUID().slice(0, 8)}`;
    let handlerCalls = 0;

    const subscription = await consumer.consume<PaymentCompleted>(
      {
        queue: CONSUMER_TEST_QUEUE,
        consumerName,
        deduplicationStore: processedStore,
        maxRetries: 1,
        retryDelayMs: 200,
        maxRetryDelayMs: 200,
      },
      async () => {
        handlerCalls += 1;
        throw new Error('Always fails transiently');
      },
    );

    const dlqMessages: string[] = [];
    const { consumerTag: dlqTag } = await verifierChannel!.consume(
      DEAD_LETTER_QUEUES.notification,
      (msg) => {
        if (!msg) {
          return;
        }
        verifierChannel!.ack(msg);
        dlqMessages.push(msg.content.toString('utf8'));
      },
    );

    try {
      // 1. Poison non-JSON payload -> immediate DLQ without invoking handler
      verifierChannel!.sendToQueue(
        CONSUMER_TEST_QUEUE,
        Buffer.from('not-valid-json', 'utf8'),
        { persistent: true },
      );

      // 2. Valid envelope whose handler keeps failing -> 1 delayed retry, then DLQ
      const failingEnvelope = createPaymentEnvelope(`evt-dlq-${randomUUID()}`);
      verifierChannel!.sendToQueue(
        CONSUMER_TEST_QUEUE,
        Buffer.from(JSON.stringify(failingEnvelope), 'utf8'),
        { persistent: true, contentType: 'application/json' },
      );

      await waitFor(
        () => (dlqMessages.length >= 2 ? dlqMessages : undefined),
        10_000,
      );

      expect(dlqMessages).toContain('not-valid-json');
      expect(
        dlqMessages.some((raw) => raw.includes(failingEnvelope.messageId)),
      ).toBe(true);
      // Poison message never invoked handler; failingEnvelope invoked handler twice (initial + 1 retry)
      expect(handlerCalls).toBe(2);
    } finally {
      await verifierChannel!.cancel(dlqTag);
      await subscription.cancel();
    }
  });
});
