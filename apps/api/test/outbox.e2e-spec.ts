import { randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  EXCHANGES,
  type Envelope,
  type EventPublisher,
  type PaymentCompleted,
} from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { eq, inArray, sql } from 'drizzle-orm';
import { Money, SystemClock } from '@repo/shared-kernel';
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
  BillerOutcomeHandler,
  Payment,
  PaymentTrigger,
} from '../src/modules/payments/index.js';
import { DrizzlePaymentRepository } from '../src/modules/payments/infrastructure/drizzle-payment.repository.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const EVENTS_TEST_QUEUE = 'outbox.events.e2e-test';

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

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 10_000,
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
    await verifierChannel!.purgeQueue(EVENTS_TEST_QUEUE);
  });

  it('publishes committed outbox events to RabbitMQ and marks them published', async () => {
    const envelope = createPaymentEnvelope();

    await db.transaction(async (tx) => {
      await outboxWriter.enqueue(envelope, tx);
    });

    const delivery = consumeMessages(verifierChannel!, EVENTS_TEST_QUEUE, 1);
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

    const queued = await verifierChannel!.get(EVENTS_TEST_QUEUE, {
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

    const delivery = consumeMessages(verifierChannel!, EVENTS_TEST_QUEUE, 1);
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
      EVENTS_TEST_QUEUE,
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

  it('keeps a completed payment event pending while RabbitMQ is stopped and delivers it after restart', async () => {
    await expect(messagingHealth.checkHealth()).resolves.toBe('up');

    // Close the verifier before stopping the broker so it cannot emit an
    // unhandled connection error; it is reopened after the restart.
    await verifierChannel?.close();
    verifierChannel = undefined;
    await verifierConnection?.close();
    verifierConnection = undefined;

    const ledger = app!.get(WalletLedgerService);
    const holds = app!.get(WalletHoldService);
    const outcomeHandler = app!.get(BillerOutcomeHandler);
    const clock = new SystemClock();
    const paymentsRepository = new DrizzlePaymentRepository(db, clock);

    const waitForHealth = (expected: 'up' | 'down', timeoutMs = 20_000) =>
      waitFor(
        async () => {
          const status = await messagingHealth.checkHealth();
          return status === expected ? true : undefined;
        },
        `RabbitMQ health ${expected}`,
        timeoutMs,
      );

    const waitForOutboxRow = (
      messageId: string,
      predicate: (row: typeof outboxMessages.$inferSelect) => boolean,
      timeoutMs = 10_000,
    ) =>
      waitFor(
        async () => {
          const [row] = await db
            .select()
            .from(outboxMessages)
            .where(eq(outboxMessages.messageId, messageId));
          return row && predicate(row) ? row : undefined;
        },
        `outbox row ${messageId}`,
        timeoutMs,
      );

    const createAccount = async (): Promise<string> => {
      const accountId = randomUUID();
      await testDb!.pool.query(
        `INSERT INTO accounts.account (id, role, name, email)
         VALUES ($1, 'customer', 'Outage Customer', $2)`,
        [accountId, `${accountId}@example.test`],
      );
      return accountId;
    };

    let brokerStopped = false;
    let relay: OutboxRelay | undefined;
    try {
      await testBroker!.container.exec(['rabbitmqctl', 'stop_app']);
      brokerStopped = true;
      await waitForHealth('down');

      const customerId = await createAccount();
      const fundingAccountId = await createAccount();
      const customerWallet = await ledger.createWalletForAccount(customerId);
      const fundingWallet =
        await ledger.createWalletForAccount(fundingAccountId);
      await ledger.createLedgerTransaction({
        reference: randomUUID(),
        entries: [
          { walletId: customerWallet.id, amount: '100.00' },
          { walletId: fundingWallet.id, amount: '-100.00' },
        ],
      });

      const payment = Payment.create(
        {
          id: randomUUID(),
          reference: `PAY-${randomUUID()}`,
          customerId,
          billerId: 'biller-outage-e2e',
          amount: new Money('90.00', 'EGP'),
          fee: new Money('10.00', 'EGP'),
          commission: new Money('0.00', 'EGP'),
          total: new Money('100.00', 'EGP'),
        },
        clock,
      );
      payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
      payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);
      await paymentsRepository.create(payment);
      await holds.holdFunds({
        paymentId: payment.id,
        walletId: customerWallet.id,
        amount: '100.00',
        actorId: customerId,
      });

      // Complete the payment while RabbitMQ is unavailable. The payment row
      // and its outbox event must commit together.
      const outcome = await outcomeHandler.applyBillerOutcome({
        paymentId: payment.id,
        reference: payment.reference,
        status: 'COMPLETED',
        actorId: customerId,
        metadata: { billerReference: 'outage-biller-ref' },
      });
      expect(outcome.disposition).toBe('APPLIED');

      const messageId = `payment-completed:${payment.id}`;
      const pending = await waitForOutboxRow(messageId, () => true);
      expect(pending.publishedAt).toBeNull();

      // Run a real relay while the broker is stopped: it must record the
      // failure and keep the event pending rather than dropping it.
      relay = new OutboxRelay(
        new DrizzleOutboxStore(db),
        eventPublisher,
        messagingHealth,
        {
          batchSize: 10,
          pollIntervalMs: 50,
          leaseMs: 30_000,
          baseRetryDelayMs: 100,
          maxRetryDelayMs: 400,
        },
      );
      relay.onApplicationBootstrap();

      const failedAttempt = await waitForOutboxRow(
        messageId,
        (row) => row.attempts >= 1 && row.lastError !== null,
      );
      expect(failedAttempt.publishedAt).toBeNull();

      await testBroker!.container.exec(['rabbitmqctl', 'start_app']);
      brokerStopped = false;
      await waitForHealth('up');

      verifierConnection = await connect(testBroker!.amqpUrl);
      verifierChannel = await verifierConnection.createChannel();

      const delivered = await consumeMessages(
        verifierChannel,
        EVENTS_TEST_QUEUE,
        1,
        20_000,
      );
      expect(delivered).toHaveLength(1);
      expect(delivered[0]).toMatchObject({
        messageId,
        type: 'payment.completed',
        payload: {
          paymentId: payment.id,
          reference: payment.reference,
          customerId,
          total: '100.00',
        },
      });

      const published = await waitForOutboxRow(
        messageId,
        (row) => row.publishedAt !== null,
      );
      expect(published.publishedAt).toBeInstanceOf(Date);
    } finally {
      await relay?.onApplicationShutdown();
      if (brokerStopped) {
        try {
          await testBroker!.container.exec(['rabbitmqctl', 'start_app']);
        } catch {
          // The broker is already running or the container is gone.
        }
      }
    }
  });
});
