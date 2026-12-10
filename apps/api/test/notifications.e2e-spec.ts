import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { databaseConfig } from '../src/config/index.js';
import { DATABASE_CONNECTION, DatabaseModule, type Database } from '../src/database/index.js';
import {
  EMAIL_NOTIFICATION_CHANNEL,
  NOTIFICATION_REPOSITORY,
  NotificationsModule,
  PUSH_NOTIFICATION_CHANNEL,
  SMS_NOTIFICATION_CHANNEL,
  type EmailNotificationChannel,
  type NotificationRepository,
  type PushNotificationChannel,
  type SmsNotificationChannel,
} from '../src/modules/notifications/index.js';
import {
  notificationAttempts,
  notifications,
} from '../src/modules/notifications/infrastructure/notifications.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

function postgresErrorCode(error: unknown): string | undefined {
  let current: unknown = error;

  while (current && typeof current === 'object') {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

describe('Notifications infrastructure (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase | undefined;
  let app: INestApplication<App> | undefined;
  let db: Database;
  let repository: NotificationRepository;
  let smsChannel: SmsNotificationChannel;
  let emailChannel: EmailNotificationChannel;
  let pushChannel: PushNotificationChannel;

  let previousDatabaseUrl: string | undefined;
  let previousSmsAlwaysFail: string | undefined;

  beforeAll(async () => {
    previousDatabaseUrl = process.env.DATABASE_URL;
    previousSmsAlwaysFail = process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL;

    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    process.env.DATABASE_URL = testDb.connectionUri;
    process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL = 'false';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [databaseConfig],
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
    repository = app.get<NotificationRepository>(NOTIFICATION_REPOSITORY);
    smsChannel = app.get<SmsNotificationChannel>(SMS_NOTIFICATION_CHANNEL);
    emailChannel = app.get<EmailNotificationChannel>(EMAIL_NOTIFICATION_CHANNEL);
    pushChannel = app.get<PushNotificationChannel>(PUSH_NOTIFICATION_CHANNEL);
  });

  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await testDb?.stop();
      if (previousDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
      } else {
        process.env.DATABASE_URL = previousDatabaseUrl;
      }
      if (previousSmsAlwaysFail === undefined) {
        delete process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL;
      } else {
        process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL = previousSmsAlwaysFail;
      }
    }
  });

  it('persists notifications and tracks linked delivery attempts across channels', async () => {
    const paymentId = randomUUID();
    const created = await repository.create({
      recipientId: `cust-${randomUUID()}`,
      paymentId,
      eventType: 'payment.completed',
      messageId: `payment-completed:${paymentId}`,
      templateCode: 'PAYMENT_COMPLETED_SMS',
      channel: 'sms',
      title: 'Payment Completed',
      message: 'PayLink: Payment PAY-1001 of 125.50 EGP completed.',
      params: { reference: 'PAY-1001', total: '125.50' },
    });

    expect(created.status).toBe('pending');
    expect(created.attempts).toBe(0);

    const smsResult = await smsChannel.send({
      recipientId: created.recipientId,
      notificationId: created.id,
      eventType: created.eventType,
      message: created.message,
    });
    expect(smsResult.status).toBe('sent');

    const recorded = await repository.recordAttempt({
      notificationId: created.id,
      attemptNumber: 1,
      channel: 'sms',
      status: 'sent',
      providerMessageId:
        smsResult.status === 'sent' ? smsResult.providerMessageId : undefined,
      attemptedAt: new Date('2026-12-09T12:00:00.000Z'),
      nextNotificationStatus: 'sent',
    });

    expect(recorded.notification.status).toBe('sent');
    expect(recorded.notification.attempts).toBe(1);
    expect(recorded.notification.sentAt).toEqual(
      new Date('2026-12-09T12:00:00.000Z'),
    );
    expect(recorded.attempt.notificationId).toBe(created.id);
    expect(recorded.attempt.attemptNumber).toBe(1);

    const loaded = await repository.findById(created.id);
    expect(loaded).not.toBeNull();
    expect(loaded?.attemptsList).toHaveLength(1);
    expect(loaded?.attemptsList[0]?.id).toBe(recorded.attempt.id);

    const emailResult = await emailChannel.send({
      recipientId: created.recipientId,
      subject: 'Receipt',
      body: 'Paid',
    });
    const pushResult = await pushChannel.send({
      recipientId: created.recipientId,
      title: 'Receipt',
      body: 'Paid',
    });
    expect(emailResult.status).toBe('sent');
    expect(pushResult.status).toBe('sent');
  });

  it('enforces foreign key, unique attempt, and check constraints on notification_attempts', async () => {
    let fkError: unknown;
    try {
      await db.insert(notificationAttempts).values({
        notificationId: randomUUID(),
        attemptNumber: 1,
        channel: 'sms',
        status: 'failed',
        errorCode: 'ERR',
        errorMessage: 'missing parent',
      });
    } catch (error) {
      fkError = error;
    }
    expect(postgresErrorCode(fkError)).toBe('23503');

    const created = await repository.create({
      recipientId: `cust-${randomUUID()}`,
      eventType: 'payment.failed',
      templateCode: 'PAYMENT_FAILED_SMS',
      channel: 'sms',
      title: 'Payment Failed',
      message: 'Failed',
    });

    await repository.recordAttempt({
      notificationId: created.id,
      attemptNumber: 1,
      channel: 'sms',
      status: 'failed',
      errorCode: 'SMS_STUB_ALWAYS_FAIL',
      errorMessage: 'SMS stub is configured to always fail',
      attemptedAt: new Date(),
      nextNotificationStatus: 'failed',
    });

    let uniqueError: unknown;
    try {
      await db.insert(notificationAttempts).values({
        notificationId: created.id,
        attemptNumber: 1,
        channel: 'sms',
        status: 'failed',
      });
    } catch (error) {
      uniqueError = error;
    }
    expect(postgresErrorCode(uniqueError)).toBe('23505');

    let checkError: unknown;
    try {
      await db.insert(notifications).values({
        recipientId: `cust-${randomUUID()}`,
        eventType: 'payment.completed',
        templateCode: 'BAD',
        channel: 'fax',
        title: 'Bad',
        message: 'Bad',
      });
    } catch (error) {
      checkError = error;
    }
    expect(postgresErrorCode(checkError)).toBe('23514');

    await db.delete(notifications).where(eq(notifications.id, created.id));
    const orphanedAttempts = await db
      .select()
      .from(notificationAttempts)
      .where(eq(notificationAttempts.notificationId, created.id));
    expect(orphanedAttempts).toEqual([]);
  });

  it('wires NOTIFICATIONS_SMS_ALWAYS_FAIL=true deterministically in NotificationsModule', async () => {
    const previous = process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL;
    process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL = 'true';

    const failingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          load: [databaseConfig],
          ignoreEnvFile: true,
        }),
        DatabaseModule,
        NotificationsModule,
      ],
    }).compile();
    const failingApp = failingModule.createNestApplication();
    await failingApp.init();

    try {
      const failingSms = failingApp.get<SmsNotificationChannel>(
        SMS_NOTIFICATION_CHANNEL,
      );
      const result = await failingSms.send({
        recipientId: 'cust-always-fail',
        message: 'Should fail',
      });
      expect(result).toMatchObject({
        status: 'failed',
        channel: 'sms',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
      });
    } finally {
      await failingApp.close();
      if (previous === undefined) {
        delete process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL;
      } else {
        process.env.NOTIFICATIONS_SMS_ALWAYS_FAIL = previous;
      }
    }
  });
});
