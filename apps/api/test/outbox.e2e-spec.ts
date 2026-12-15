import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  QUEUES,
  type Envelope,
  type EventPublisher,
  type PaymentCompleted,
} from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { eq, inArray, sql } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { DATABASE_CONNECTION, type Database } from '../src/database/index.js';
import {
  EVENT_PUBLISHER,
  MESSAGING_HEALTH,
  type MessagingHealth,
} from '../src/messaging/index.js';
import {
  OUTBOX_WRITER,
  type OutboxWriter,
} from '../src/modules/outbox/index.js';
import { DrizzleOutboxStore } from '../src/modules/outbox/infrastructure/drizzle-outbox.store.js';
import { OutboxRelay } from '../src/modules/outbox/infrastructure/outbox-relay.worker.js';
import { outboxMessages } from '../src/modules/outbox/infrastructure/outbox.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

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

async function consumeMessages(
  channel: Channel,
  queue: string,
  expectedCount: number,
  timeoutMs = 10_000,
): Promise<Envelope<PaymentCompleted>[]> {
  const received: Envelope<PaymentCompleted>[] = [];

  return new Promise((resolvePromise, rejectPromise) => {
    let consumerTag: string | undefined;
    const timer = setTimeout(() => {
      if (consumerTag) {
        void channel.cancel(consumerTag);
      }
      rejectPromise(
        new Error(
          `Timed out waiting for ${expectedCount} messages (got ${received.length})`,
        ),
      );
    }, timeoutMs);

    void channel
      .consume(queue, (msg) => {
        if (!msg) {
          return;
        }
        channel.ack(msg);
        received.push(
          JSON.parse(
            msg.content.toString('utf8'),
          ) as Envelope<PaymentCompleted>,
        );

        if (received.length >= expectedCount) {
          clearTimeout(timer);
          if (consumerTag) {
            void channel.cancel(consumerTag);
          }
          resolvePromise(received);
        }
      })
      .then((res) => {
        consumerTag = res.consumerTag;
        if (received.length >= expectedCount) {
          clearTimeout(timer);
          void channel.cancel(consumerTag);
          resolvePromise(received);
        }
      })
      .catch((error) => {
        clearTimeout(timer);
        rejectPromise(error);
      });
  });
}

describe('Transactional Outbox (e2e)', () => {
  let app: INestApplication<App> | undefined;
  let testDb: StartedPostgresTestDatabase | undefined;
  let testBroker: StartedRabbitMqTestBroker | undefined;
  let verifierConnection: ChannelModel | undefined;
  let verifierChannel: Channel | undefined;
  let db: Database;
  let outboxWriter: OutboxWriter;
  let outboxRelay: OutboxRelay;
  let eventPublisher: EventPublisher;
  let messagingHealth: MessagingHealth;

  let previousDatabaseUrl: string | undefined;
  let previousRabbitMqUrl: string | undefined;
  let previousJwtSecret: string | undefined;
  let previousPollMs: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousRabbitMqUrl = process.env.RABBITMQ_URL;
    previousJwtSecret = process.env.JWT_SECRET;
    previousPollMs = process.env.MESSAGING_OUTBOX_POLL_MS;

    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.RABBITMQ_URL = testBroker.amqpUrl;
    process.env.JWT_SECRET ??= randomBytes(32).toString('hex');
    // Keep background timer inactive during deterministic runOnce() tests.
    process.env.MESSAGING_OUTBOX_POLL_MS = '600000';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    db = app.get<Database>(DATABASE_CONNECTION);
    outboxWriter = app.get<OutboxWriter>(OUTBOX_WRITER);
    outboxRelay = app.get(OutboxRelay);
    eventPublisher = app.get<EventPublisher>(EVENT_PUBLISHER);
    messagingHealth = app.get<MessagingHealth>(MESSAGING_HEALTH);

    verifierConnection = await connect(testBroker.amqpUrl);
    verifierChannel = await verifierConnection.createChannel();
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

          if (previousPollMs === undefined) {
            delete process.env.MESSAGING_OUTBOX_POLL_MS;
          } else {
            process.env.MESSAGING_OUTBOX_POLL_MS = previousPollMs;
          }

          await Promise.all([testDb?.stop(), testBroker?.stop()]);
        }
      }
    }
  });

  beforeEach(async () => {
    await db.delete(outboxMessages);
    await verifierChannel!.purgeQueue(QUEUES.notification);
  });

  it('publishes committed outbox events to RabbitMQ and marks them published', async () => {
    const envelope = createPaymentEnvelope();

    await db.transaction(async (tx) => {
      await outboxWriter.enqueue(envelope, tx);
    });

    const delivery = consumeMessages(verifierChannel!, QUEUES.notification, 1);
    const attempted = await outboxRelay.runOnce();

    expect(attempted).toBe(1);
    await expect(delivery).resolves.toEqual([envelope]);

    const [row] = await db
      .select()
      .from(outboxMessages)
      .where(eq(outboxMessages.messageId, envelope.messageId));

    expect(row).toBeDefined();
    expect(row.attempts).toBe(1);
    expect(row.publishedAt).toBeInstanceOf(Date);
    expect(row.lastError).toBeNull();
  });

  it('drops enqueued events when the enclosing transaction rolls back', async () => {
    const envelope = createPaymentEnvelope();

    await expect(
      db.transaction(async (tx) => {
        await outboxWriter.enqueue(envelope, tx);
        throw new Error('simulated business failure');
      }),
    ).rejects.toThrow('simulated business failure');

    const rows = await db
      .select()
      .from(outboxMessages)
      .where(eq(outboxMessages.messageId, envelope.messageId));
    expect(rows).toEqual([]);

    const attempted = await outboxRelay.runOnce();
    expect(attempted).toBe(0);

    const queued = await verifierChannel!.get(QUEUES.notification, {
      noAck: true,
    });
    expect(queued).toBe(false);
  });

  it('records failures with retry backoff during broker outage and publishes once recovered', async () => {
    const envelope = createPaymentEnvelope();

    await db.transaction(async (tx) => {
      await outboxWriter.enqueue(envelope, tx);
    });

    let brokerUp = false;
    const flakyPublisher: EventPublisher = {
      publish: async (event) => {
        if (!brokerUp) {
          throw new Error('broker unavailable');
        }
        await eventPublisher.publish(event);
      },
    };

    const store = new DrizzleOutboxStore(db);
    const relay = new OutboxRelay(store, flakyPublisher, messagingHealth, {
      batchSize: 10,
      pollIntervalMs: 1000,
      leaseMs: 30_000,
      baseRetryDelayMs: 5_000,
      maxRetryDelayMs: 60_000,
    });

    // Attempt 1 fails during outage.
    await expect(relay.runOnce()).resolves.toBe(1);

    const [afterFailure] = await db
      .select()
      .from(outboxMessages)
      .where(eq(outboxMessages.messageId, envelope.messageId));

    expect(afterFailure.attempts).toBe(1);
    expect(afterFailure.publishedAt).toBeNull();
    expect(afterFailure.lastError).toBe('broker unavailable');
    expect(afterFailure.availableAt.getTime()).toBeGreaterThan(Date.now());

    // Immediate retry is skipped while backoff window is active.
    await expect(relay.runOnce()).resolves.toBe(0);

    // Advance availability and restore broker.
    await db
      .update(outboxMessages)
      .set({ availableAt: sql`now() - interval '1 second'` })
      .where(eq(outboxMessages.id, afterFailure.id));
    brokerUp = true;

    const delivery = consumeMessages(verifierChannel!, QUEUES.notification, 1);
    await expect(relay.runOnce()).resolves.toBe(1);
    await expect(delivery).resolves.toEqual([envelope]);

    const [afterRecovery] = await db
      .select()
      .from(outboxMessages)
      .where(eq(outboxMessages.messageId, envelope.messageId));

    expect(afterRecovery.attempts).toBe(2);
    expect(afterRecovery.publishedAt).toBeInstanceOf(Date);
  });

  it('prevents duplicate rows per messageId and duplicate claims across concurrent relays', async () => {
    const duplicateEnvelope = createPaymentEnvelope('evt-dedup-1');
    const batchEnvelopes = [
      duplicateEnvelope,
      ...Array.from({ length: 5 }, (_, index) =>
        createPaymentEnvelope(`evt-concurrent-${index}`),
      ),
    ];

    await db.transaction(async (tx) => {
      await outboxWriter.enqueue(duplicateEnvelope, tx);
      // Duplicate messageId in the same/subsequent transaction is ignored.
      for (const envelope of batchEnvelopes) {
        await outboxWriter.enqueue(envelope, tx);
      }
    });

    const rows = await db
      .select()
      .from(outboxMessages)
      .where(
        inArray(
          outboxMessages.messageId,
          batchEnvelopes.map((e) => e.messageId),
        ),
      );
    expect(rows).toHaveLength(batchEnvelopes.length);

    const storeA = new DrizzleOutboxStore(db);
    const storeB = new DrizzleOutboxStore(db);
    const relayOptions = {
      batchSize: 3,
      pollIntervalMs: 1000,
      leaseMs: 30_000,
      baseRetryDelayMs: 1000,
      maxRetryDelayMs: 60_000,
    };
    const relayA = new OutboxRelay(
      storeA,
      eventPublisher,
      messagingHealth,
      relayOptions,
    );
    const relayB = new OutboxRelay(
      storeB,
      eventPublisher,
      messagingHealth,
      relayOptions,
    );

    const delivery = consumeMessages(
      verifierChannel!,
      QUEUES.notification,
      batchEnvelopes.length,
    );
    const [countA, countB] = await Promise.all([
      relayA.runOnce(),
      relayB.runOnce(),
    ]);

    expect(countA + countB).toBe(batchEnvelopes.length);
    const delivered = await delivery;
    const deliveredIds = delivered
      .map((event) => event.messageId)
      .sort((a, b) => a.localeCompare(b));
    expect(deliveredIds).toEqual(
      batchEnvelopes
        .map((event) => event.messageId)
        .sort((a, b) => a.localeCompare(b)),
    );

    // No further unclaimed rows remain.
    await expect(relayA.runOnce()).resolves.toBe(0);
  });

  it('skips polling on bootstrap when RabbitMQ is disabled', async () => {
    const previousUrl = process.env.RABBITMQ_URL;
    const previousPoll = process.env.MESSAGING_OUTBOX_POLL_MS;
    delete process.env.RABBITMQ_URL;
    process.env.MESSAGING_OUTBOX_POLL_MS = '25';

    let inMemoryApp: INestApplication<App> | undefined;
    try {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      inMemoryApp = moduleFixture.createNestApplication();
      inMemoryApp.enableShutdownHooks();
      await inMemoryApp.init();

      const inMemoryHealth = inMemoryApp.get<MessagingHealth>(MESSAGING_HEALTH);
      expect(inMemoryHealth.isEnabled()).toBe(false);

      const envelope = createPaymentEnvelope('evt-in-memory-skip');
      await db.transaction(async (tx) => {
        await outboxWriter.enqueue(envelope, tx);
      });

      await new Promise((resolveWait) => setTimeout(resolveWait, 120));

      const [row] = await db
        .select()
        .from(outboxMessages)
        .where(eq(outboxMessages.messageId, envelope.messageId));

      expect(row.attempts).toBe(0);
      expect(row.publishedAt).toBeNull();
    } finally {
      await inMemoryApp?.close();
      if (previousUrl !== undefined) {
        process.env.RABBITMQ_URL = previousUrl;
      }
      if (previousPoll !== undefined) {
        process.env.MESSAGING_OUTBOX_POLL_MS = previousPoll;
      }
    }
  });
});
