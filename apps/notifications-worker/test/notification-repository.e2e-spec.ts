import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import {
  ConflictDomainError,
  EntityNotFoundError,
} from '@repo/shared-kernel';
import {
  DrizzleNotificationRepository,
  notificationAttempts,
  notifications as notificationsTable,
} from '@repo/notifications';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('Notification repository guards (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let repository: DrizzleNotificationRepository;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../../api/drizzle'),
    });
    repository = new DrizzleNotificationRepository(testDb.db);
  });

  afterAll(async () => {
    await testDb?.stop();
  });

  const createNotification = (overrides: {
    messageId?: string;
    channel?: 'sms' | 'push' | 'email';
    paymentId?: string;
  } = {}) => {
    const paymentId = overrides.paymentId ?? randomUUID();
    return repository.create({
      recipientId: `cust-${randomUUID()}`,
      paymentId,
      eventType: 'payment.completed',
      messageId: overrides.messageId ?? `payment-completed:${paymentId}`,
      templateCode: 'PAYMENT_COMPLETED_SMS',
      channel: overrides.channel ?? 'sms',
      title: 'Payment Completed',
      message: 'PayLink: Payment PAY-1 of 125.50 EGP completed.',
      params: { reference: 'PAY-1', total: '125.50' },
    });
  };

  it('enforces unique (message_id, channel) identity while allowing one row per channel', async () => {
    const paymentId = randomUUID();
    const messageId = `payment-completed:${paymentId}`;
    const sms = await createNotification({ paymentId, messageId, channel: 'sms' });
    const push = await createNotification({ paymentId, messageId, channel: 'push' });

    expect(sms).toMatchObject({
      status: 'pending',
      attempts: 0,
      messageId,
      channel: 'sms',
    });
    expect(push).toMatchObject({
      status: 'pending',
      attempts: 0,
      messageId,
      channel: 'push',
    });

    await expect(
      createNotification({ paymentId, messageId, channel: 'sms' }),
    ).rejects.toMatchObject({
      constructor: ConflictDomainError,
      code: 'NOTIFICATION_CONFLICT',
    });

    const rows = await testDb.db
      .select()
      .from(notificationsTable)
      .where(eq(notificationsTable.paymentId, paymentId))
      .orderBy(asc(notificationsTable.channel));
    expect(rows.map((row) => row.channel)).toEqual(['push', 'sms']);
  });

  it('records sequential attempts and rejects out-of-sequence or terminal updates', async () => {
    const notification = await createNotification();

    const first = await repository.recordAttempt({
      notificationId: notification.id,
      attemptNumber: 1,
      channel: 'sms',
      status: 'failed',
      errorCode: 'SMS_TRANSIENT',
      errorMessage: 'Temporary provider outage',
      attemptedAt: new Date('2026-12-18T10:00:00.000Z'),
      nextNotificationStatus: 'failed',
    });
    expect(first.notification).toMatchObject({
      status: 'failed',
      attempts: 1,
      sentAt: null,
    });

    await expect(
      repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: 1,
        channel: 'sms',
        status: 'failed',
        errorCode: 'DUPLICATE',
        nextNotificationStatus: 'failed',
      }),
    ).rejects.toMatchObject({
      constructor: ConflictDomainError,
      code: 'NOTIFICATION_ATTEMPT_CONFLICT',
    });

    await expect(
      repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: 3,
        channel: 'sms',
        status: 'failed',
        errorCode: 'OUT_OF_SEQUENCE',
        nextNotificationStatus: 'failed',
      }),
    ).rejects.toMatchObject({
      constructor: ConflictDomainError,
      code: 'NOTIFICATION_ATTEMPT_CONFLICT',
    });

    await repository.recordAttempt({
      notificationId: notification.id,
      attemptNumber: 2,
      channel: 'sms',
      status: 'sent',
      providerMessageId: 'provider-msg-2',
      attemptedAt: new Date('2026-12-18T10:05:00.000Z'),
      nextNotificationStatus: 'sent',
    });

    const loaded = await repository.findById(notification.id);
    expect(loaded).not.toBeNull();
    expect(loaded).toMatchObject({
      status: 'sent',
      attempts: 2,
      sentAt: new Date('2026-12-18T10:05:00.000Z'),
    });
    expect(
      loaded?.attemptsList.map((attempt) => ({
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        errorCode: attempt.errorCode,
        providerMessageId: attempt.providerMessageId,
      })),
    ).toEqual([
      {
        attemptNumber: 1,
        status: 'failed',
        errorCode: 'SMS_TRANSIENT',
        providerMessageId: null,
      },
      {
        attemptNumber: 2,
        status: 'sent',
        errorCode: null,
        providerMessageId: 'provider-msg-2',
      },
    ]);

    await expect(
      repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: 3,
        channel: 'sms',
        status: 'failed',
        errorCode: 'LATE_RETRY',
        nextNotificationStatus: 'undelivered',
      }),
    ).rejects.toMatchObject({
      constructor: ConflictDomainError,
      code: 'NOTIFICATION_TERMINAL',
    });

    const terminal = await createNotification();
    await repository.recordAttempt({
      notificationId: terminal.id,
      attemptNumber: 1,
      channel: 'sms',
      status: 'failed',
      errorCode: 'SMS_INVALID_RECIPIENT',
      nextNotificationStatus: 'undelivered',
    });

    await expect(
      repository.recordAttempt({
        notificationId: terminal.id,
        attemptNumber: 2,
        channel: 'sms',
        status: 'failed',
        errorCode: 'LATE_RETRY',
        nextNotificationStatus: 'failed',
      }),
    ).rejects.toMatchObject({
      constructor: ConflictDomainError,
      code: 'NOTIFICATION_TERMINAL',
    });

    const undelivered = await repository.findById(terminal.id);
    expect(undelivered).toMatchObject({
      status: 'undelivered',
      attempts: 1,
      sentAt: null,
    });
    expect(undelivered?.attemptsList).toHaveLength(1);
  });

  it('serializes concurrent processing on one notification row so the provider work runs once', async () => {
    const notification = await createNotification();
    let providerCalls = 0;
    let activeCallbacks = 0;
    let maxConcurrentCallbacks = 0;

    const process = () =>
      repository.processLockedNotification(
        notification.id,
        async ({ notification: current }) => {
          activeCallbacks += 1;
          maxConcurrentCallbacks = Math.max(
            maxConcurrentCallbacks,
            activeCallbacks,
          );
          providerCalls += 1;
          await new Promise((resolveWait) => setTimeout(resolveWait, 150));
          activeCallbacks -= 1;
          return {
            kind: 'attempt',
            status: 'sent',
            providerMessageId: `provider-${current.id}`,
            attemptedAt: new Date('2026-12-18T11:00:00.000Z'),
            nextNotificationStatus: 'sent',
          };
        },
      );

    const [first, second] = await Promise.all([process(), process()]);

    expect(maxConcurrentCallbacks).toBe(1);
    expect(providerCalls).toBe(1);
    expect(
      [first.decision, second.decision].filter(
        (decision) => decision.kind === 'attempt',
      ),
    ).toHaveLength(1);
    expect(
      [first.decision, second.decision].filter(
        (decision) =>
          decision.kind === 'skip' && decision.reason === 'TERMINAL',
      ),
    ).toHaveLength(1);
    expect([first.notification.status, second.notification.status]).toContain(
      'sent',
    );

    const loaded = await repository.findById(notification.id);
    expect(loaded).toMatchObject({ status: 'sent', attempts: 1 });
    expect(loaded?.attemptsList).toHaveLength(1);
  });

  it('persists a four-attempt retryable exhaustion log without overwriting terminal state', async () => {
    const notification = await createNotification();

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: attempt,
        channel: 'sms',
        status: 'failed',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
        errorMessage: 'SMS stub is configured to always fail',
        attemptedAt: new Date(`2026-12-18T12:0${attempt}:00.000Z`),
        nextNotificationStatus: attempt === 4 ? 'undelivered' : 'failed',
      });
    }

    const exhausted = await repository.findById(notification.id);
    expect(exhausted).toMatchObject({
      status: 'undelivered',
      attempts: 4,
      sentAt: null,
    });
    expect(
      exhausted?.attemptsList.map((attempt) => ({
        attemptNumber: attempt.attemptNumber,
        status: attempt.status,
        errorCode: attempt.errorCode,
      })),
    ).toEqual([
      {
        attemptNumber: 1,
        status: 'failed',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
      },
      {
        attemptNumber: 2,
        status: 'failed',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
      },
      {
        attemptNumber: 3,
        status: 'failed',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
      },
      {
        attemptNumber: 4,
        status: 'failed',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
      },
    ]);

    const storedAttempts = await testDb.db
      .select()
      .from(notificationAttempts)
      .where(eq(notificationAttempts.notificationId, notification.id))
      .orderBy(asc(notificationAttempts.attemptNumber));
    expect(storedAttempts).toHaveLength(4);
    expect(storedAttempts.every((attempt) => attempt.status === 'failed')).toBe(
      true,
    );
  });

  it('throws a domain error when locking or recording against a missing notification', async () => {
    const missingId = randomUUID();

    await expect(
      repository.recordAttempt({
        notificationId: missingId,
        attemptNumber: 1,
        channel: 'sms',
        status: 'failed',
        nextNotificationStatus: 'failed',
      }),
    ).rejects.toBeInstanceOf(EntityNotFoundError);

    await expect(
      repository.processLockedNotification(missingId, async () => ({
        kind: 'skip',
        reason: 'TERMINAL',
      })),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });
});
