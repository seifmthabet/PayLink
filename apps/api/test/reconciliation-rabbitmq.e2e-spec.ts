import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import {
  EXCHANGES,
  QUEUES,
  type Envelope,
  type JobScheduler,
  type ReconciliationRunJob,
} from '@repo/contracts';
import { connect, type Channel, type ChannelModel } from 'amqplib';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { Role } from '../src/common/auth/roles.enum.js';
import { JOB_SCHEDULER } from '../src/messaging/index.js';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import {
  ReconciliationRunPublisher,
  ReconciliationReportService,
} from '../src/modules/reconciliation/index.js';
import { DrizzleSettlementFileStore } from '../src/modules/reconciliation/infrastructure/drizzle-settlement-file.store.js';
import {
  DEAD_LETTER_QUEUES,
} from '../src/messaging/rabbitmq.topology.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';
import {
  startRabbitMqTestBroker,
  type StartedRabbitMqTestBroker,
} from './helpers/rabbitmq-testcontainer.js';

const VERIFIER_QUEUE = 'reconciliation.run.verify';
const GOOD_DATE = '2026-12-12';
const BAD_DATE = '2026-12-13';

interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}

async function waitFor<T>(
  probe: () => Promise<T | undefined>,
  description: string,
  timeoutMs = 30_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value !== undefined) return value;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

describe('Broker-driven reconciliation over real RabbitMQ and PostgreSQL (e2e)', () => {
  let app: INestApplication;
  let testDb: StartedPostgresTestDatabase;
  let testBroker: StartedRabbitMqTestBroker;
  let observer: Pool;
  let verifierConnection: ChannelModel;
  let verifierChannel: Channel;
  let publisher: ReconciliationRunPublisher;
  let scheduler: JobScheduler;
  let reports: ReconciliationReportService;

  const previousEnv: Record<string, string | undefined> = {};
  const setEnv = (key: string, value: string): void => {
    if (!(key in previousEnv)) previousEnv[key] = process.env[key];
    process.env[key] = value;
  };

  const rows = async <T extends Record<string, unknown>>(
    text: string,
    values: unknown[] = [],
  ): Promise<T[]> => (await observer.query<T>(text, values)).rows;

  const readEnvelope = async (
    queue: string,
    predicate: (envelope: Envelope<unknown>) => boolean,
    description: string,
  ): Promise<Envelope<unknown>> => {
    return waitFor(async () => {
      const message = await verifierChannel.get(queue, { noAck: true });
      if (!message) return undefined;
      const envelope = JSON.parse(
        message.content.toString('utf8'),
      ) as Envelope<unknown>;
      return predicate(envelope) ? envelope : undefined;
    }, description);
  };

  beforeAll(async () => {
    [testDb, testBroker] = await Promise.all([
      startPostgresTestDatabase({
        migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
      }),
      startRabbitMqTestBroker(),
    ]);

    setEnv('DATABASE_URL', testDb.connectionUri);
    setEnv('RABBITMQ_URL', testBroker.amqpUrl);
    setEnv('RABBITMQ_CONSUMER_MAX_RETRIES', '1');
    setEnv('RABBITMQ_CONSUMER_RETRY_DELAY_MS', '100');
    setEnv('RABBITMQ_CONSUMER_MAX_RETRY_DELAY_MS', '200');
    setEnv('MESSAGING_OUTBOX_POLL_MS', '100');

    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role)
       VALUES ('cust-rmq', 'customer')`,
    );

    await testDb.pool.query(
      `INSERT INTO catalog.billers (id, code, name, protocol)
       VALUES ($1, 'ELECTROCO', 'ElectroCo', 'REST_JSON')`,
      [randomUUID()],
    );
    const biller = await testDb.pool.query<{ id: string }>(
      `SELECT id FROM catalog.billers WHERE code = 'ELECTROCO'`,
    );
    const billerId = biller.rows[0]!.id;

    await testDb.pool.query(
      `INSERT INTO payments.payment (
         id, reference, customer_id, paying_account_id, biller_id, amount, fee,
         commission, total, status, created_at, updated_at
       ) VALUES ($1, 'PL-RMQ-FAILED-LISTED', 'cust-rmq', 'cust-rmq', $2,
         '250.00', '0.00', '0.00', '250.00', 'FAILED',
         '2026-12-12T10:00:00Z', '2026-12-12T10:00:00Z')`,
      [randomUUID(), billerId],
    );

    const fileStore = new DrizzleSettlementFileStore(
      testDb.db,
      new DrizzleAuditTransactionFactory(),
    );
    await fileStore.ingest({
      billerCode: 'ELECTROCO',
      businessDate: GOOD_DATE,
      fileName: 'electroco-2026-12-12.csv',
      sha256: 'd'.repeat(64),
      content: 'crafted settlement file',
      items: [
        {
          reference: 'PL-RMQ-FAILED-LISTED',
          billerReference: 'ELC-RMQ-1',
          accountReference: '1001',
          amount: '250.00',
          status: 'PAID',
          settledAt: '2026-12-12T10:00:00.000Z',
        },
      ],
    });
    await fileStore.ingest({
      billerCode: 'UNKNOWNCO',
      businessDate: BAD_DATE,
      fileName: 'unknown-2026-12-13.csv',
      sha256: 'e'.repeat(64),
      content: 'settlement file for an unconfigured biller',
      items: [
        {
          reference: 'PL-RMQ-UNKNOWN-BILLER',
          billerReference: 'UNK-1',
          accountReference: '2001',
          amount: '50.00',
          status: 'PAID',
          settledAt: '2026-12-13T10:00:00.000Z',
        },
      ],
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.enableShutdownHooks();
    await app.init();

    publisher = app.get(ReconciliationRunPublisher);
    scheduler = app.get<JobScheduler>(JOB_SCHEDULER);
    reports = app.get(ReconciliationReportService);

    observer = new Pool({ connectionString: testDb.connectionUri, max: 2 });

    verifierConnection = await connect(testBroker.amqpUrl);
    verifierChannel = await verifierConnection.createChannel();
    await verifierChannel.assertQueue(VERIFIER_QUEUE, { durable: true });
    await verifierChannel.bindQueue(
      VERIFIER_QUEUE,
      EXCHANGES.jobs,
      QUEUES.reconciliation,
    );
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
          observer?.end().catch(() => undefined);
          await Promise.all([testDb?.stop(), testBroker?.stop()]);
          for (const [key, value] of Object.entries(previousEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }
      }
    }
  });

  it('publishes reconciliation.run, consumes it, persists the mismatch, and skips duplicate delivery', async () => {
    const paymentBefore = await rows(
      `SELECT id, status, version FROM payments.payment WHERE reference = 'PL-RMQ-FAILED-LISTED'`,
    );

    await publisher.publish(GOOD_DATE, 'system:test-reconciliation');

    const envelope = await readEnvelope(
      VERIFIER_QUEUE,
      (candidate) =>
        candidate.type === 'reconciliation.run' &&
        (candidate.payload as ReconciliationRunJob).businessDate === GOOD_DATE,
      'published reconciliation.run envelope',
    );
    expect(envelope).toMatchObject({
      type: 'reconciliation.run',
      version: 1,
      payload: {
        businessDate: GOOD_DATE,
        actorId: 'system:test-reconciliation',
      },
    });

    const difference = await waitFor(async () => {
      const found = await rows<{
        difference_type: string;
        pay_link_status: string;
        settlement_status: string;
        support_flagged: boolean;
        failed_but_listed: boolean;
        status: string;
      }>(
        `SELECT difference_type, pay_link_status, settlement_status,
                support_flagged, failed_but_listed, status
         FROM reconciliation.reconciliation_differences
         WHERE business_date = $1 AND payment_reference = 'PL-RMQ-FAILED-LISTED'`,
        [GOOD_DATE],
      );
      return found[0];
    }, 'persisted reconciliation mismatch');
    expect(difference).toEqual({
      difference_type: 'STATUS_MISMATCH',
      pay_link_status: 'FAILED',
      settlement_status: 'PAID',
      support_flagged: true,
      failed_but_listed: true,
      status: 'unreviewed',
    });

    const auditCount = async () =>
      (
        await rows<{ count: string }>(
          `SELECT count(*)::text AS count
           FROM audit.audit_log
           WHERE action = 'reconciliation.differences.recorded'
             AND details->>'businessDate' = $1`,
          [GOOD_DATE],
        )
      )[0]!.count;
    expect(await auditCount()).toBe('1');

    // Re-deliver the exact same messageId (as a broker redelivery would).
    await scheduler.schedule(
      QUEUES.reconciliation,
      envelope as Envelope<ReconciliationRunJob>,
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));

    expect(
      await rows(
        `SELECT id FROM reconciliation.reconciliation_differences
         WHERE business_date = $1 AND payment_reference = 'PL-RMQ-FAILED-LISTED'`,
        [GOOD_DATE],
      ),
    ).toHaveLength(1);
    expect(await auditCount()).toBe('1');
    expect(
      await rows(
        `SELECT id FROM messaging.processed_messages
         WHERE consumer_name = 'reconciliation-run' AND message_id = $1`,
        [envelope.messageId],
      ),
    ).toHaveLength(1);

    expect(
      await rows(
        `SELECT id, status, version FROM payments.payment WHERE reference = 'PL-RMQ-FAILED-LISTED'`,
      ),
    ).toEqual(paymentBefore);
    expect(
      await rows(`SELECT id FROM wallet.ledger_transactions`),
    ).toHaveLength(0);

    const report = await reports.generateReport(GOOD_DATE);
    expect(report.summary).toMatchObject({
      statusMismatch: 1,
      supportFlagged: 1,
      failedButListed: 1,
    });
  });

  it('triggers a reconciliation run from the admin HTTP endpoint and publishes it to RabbitMQ', async () => {
    const tokens = app.get(TokenService);
    const adminToken = (
      await tokens.issue('admin-reconciliation-e2e', {
        claims: { role: Role.Admin },
      })
    ).accessToken;
    const supportToken = (
      await tokens.issue('support-reconciliation-e2e', {
        claims: { role: Role.Support },
      })
    ).accessToken;
    const businessDate = '2026-12-14';

    await request(app.getHttpServer())
      .post('/v1/admin/reconciliation/run')
      .set('Authorization', `Bearer ${supportToken}`)
      .send({ businessDate })
      .expect(403);

    await request(app.getHttpServer())
      .post('/v1/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ businessDate: '2026-02-29' })
      .expect(422);

    const response = await request(app.getHttpServer())
      .post('/v1/admin/reconciliation/run')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ businessDate })
      .expect(202);
    expect(response.body).toMatchObject({
      businessDate,
      status: 'queued',
      itemsFound: 0,
      itemsFlagged: 0,
      completedAt: null,
      errorMessage: null,
    });
    expect(typeof response.body.id).toBe('string');

    const envelope = await readEnvelope(
      VERIFIER_QUEUE,
      (candidate) =>
        candidate.type === 'reconciliation.run' &&
        (candidate as Envelope<ReconciliationRunJob>).payload.businessDate ===
          businessDate,
      'admin-triggered reconciliation.run envelope',
    );
    expect(envelope).toMatchObject({
      type: 'reconciliation.run',
      version: 1,
      payload: {
        businessDate,
        actorId: 'admin-reconciliation-e2e',
      },
    });
  });

  it('retries a failing consumer message and routes it to the DLQ without acknowledging it as processed', async () => {
    await publisher.publish(BAD_DATE, 'system:test-reconciliation');

    const dlqMessage = await waitFor(async () => {
      const message = await verifierChannel.get(
        DEAD_LETTER_QUEUES.reconciliation,
        { noAck: true },
      );
      if (!message) return undefined;
      const envelope = JSON.parse(
        message.content.toString('utf8'),
      ) as Envelope<ReconciliationRunJob>;
      if (
        envelope.type !== 'reconciliation.run' ||
        envelope.payload.businessDate !== BAD_DATE
      ) {
        return undefined;
      }
      return { envelope, headers: message.properties.headers ?? {} };
    }, 'failed reconciliation message in DLQ');

    expect(dlqMessage.envelope.type).toBe('reconciliation.run');
    expect(Number(dlqMessage.headers['x-retry-count'])).toBe(1);

    expect(
      await rows(
        `SELECT id FROM reconciliation.reconciliation_differences WHERE business_date = $1`,
        [BAD_DATE],
      ),
    ).toHaveLength(0);
    expect(
      await rows(
        `SELECT id FROM messaging.processed_messages
         WHERE consumer_name = 'reconciliation-run' AND message_id = $1`,
        [dlqMessage.envelope.messageId],
      ),
    ).toHaveLength(0);
  });
});
