import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
  PaymentUnknown,
} from '@repo/contracts';
import { describe, expect, it } from 'vitest';

import type {
  NotificationDeliveryResult,
  PushNotificationChannel,
  PushNotificationRequest,
  SmsNotificationChannel,
  SmsNotificationRequest,
} from './notification-channel.port.js';
import type {
  CreateNotificationInput,
  LockedNotificationContext,
  LockedNotificationResult,
  NotificationAttemptDecision,
  NotificationAttemptRecord,
  NotificationRecord,
  NotificationRepository,
  NotificationWithAttemptsRecord,
  RecordNotificationAttemptInput,
  RecordedNotificationAttemptResult,
} from './notification.repository.port.js';

type PaymentNotificationEnvelope =
  | Envelope<PaymentCompleted>
  | Envelope<PaymentFailed>
  | Envelope<PaymentUnknown>;

const NOW = new Date('2026-12-17T10:00:00.000Z');

type MutableNotification = {
  -readonly [
    K in Exclude<keyof NotificationWithAttemptsRecord, 'attemptsList'>
  ]: NotificationWithAttemptsRecord[K];
} & { attemptsList: NotificationAttemptRecord[] };

class FakeNotificationRepository implements NotificationRepository {
  readonly records = new Map<string, MutableNotification>();
  private sequence = 0;

  async create(input: CreateNotificationInput): Promise<NotificationRecord> {
    this.sequence += 1;
    const id = `notification-${this.sequence}`;
    const record = {
      id,
      recipientId: input.recipientId,
      paymentId: input.paymentId ?? null,
      eventType: input.eventType,
      messageId: input.messageId ?? null,
      templateCode: input.templateCode,
      channel: input.channel,
      title: input.title,
      message: input.message,
      params: input.params ?? {},
      status: input.status ?? ('pending' as const),
      attempts: 0,
      lastAttemptAt: null,
      sentAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      attemptsList: [],
    };
    this.records.set(id, record);
    return record;
  }

  async recordAttempt(
    input: RecordNotificationAttemptInput,
  ): Promise<RecordedNotificationAttemptResult> {
    const record = this.records.get(input.notificationId);
    if (!record) {
      throw new Error(`Notification "${input.notificationId}" not found.`);
    }

    const attempt: NotificationAttemptRecord = {
      id: `attempt-${record.attempts + 1}`,
      notificationId: record.id,
      attemptNumber: input.attemptNumber,
      channel: input.channel,
      status: input.status,
      providerMessageId: input.providerMessageId ?? null,
      errorCode: input.errorCode ?? null,
      errorMessage: input.errorMessage ?? null,
      attemptedAt: input.attemptedAt ?? NOW,
    };
    record.attemptsList.push(attempt);
    record.attempts += 1;
    record.status = input.nextNotificationStatus;
    record.lastAttemptAt = attempt.attemptedAt;
    record.sentAt =
      input.status === 'sent' ? attempt.attemptedAt : record.sentAt;
    record.updatedAt = attempt.attemptedAt;
    return { notification: record, attempt };
  }

  async processLockedNotification(
    notificationId: string,
    work: (
      context: LockedNotificationContext,
    ) => Promise<NotificationAttemptDecision>,
  ): Promise<LockedNotificationResult> {
    const record = this.records.get(notificationId);
    if (!record) {
      throw new Error(`Notification "${notificationId}" not found.`);
    }
    if (record.status === 'sent' || record.status === 'undelivered') {
      return {
        notification: record,
        decision: { kind: 'skip', reason: 'TERMINAL' },
      };
    }

    const decision = await work({
      notification: record,
      latestAttempt: record.attemptsList.at(-1) ?? null,
    });
    if (decision.kind === 'skip') {
      return { notification: record, decision };
    }

    const attemptNumber = record.attempts + 1;
    const attempt: NotificationAttemptRecord = {
      id: `attempt-${attemptNumber}`,
      notificationId: record.id,
      attemptNumber,
      channel: record.channel,
      status: decision.status,
      providerMessageId: decision.providerMessageId ?? null,
      errorCode: decision.errorCode ?? null,
      errorMessage: decision.errorMessage ?? null,
      attemptedAt: decision.attemptedAt,
    };
    record.attemptsList.push(attempt);
    record.attempts = attemptNumber;
    record.status = decision.nextNotificationStatus;
    record.lastAttemptAt = decision.attemptedAt;
    record.sentAt =
      decision.status === 'sent' ? decision.attemptedAt : record.sentAt;
    record.updatedAt = decision.attemptedAt;
    return { notification: record, attempt, decision };
  }

  async findById(id: string): Promise<NotificationWithAttemptsRecord | null> {
    return this.records.get(id) ?? null;
  }

  async findByPaymentId(
    paymentId: string,
  ): Promise<readonly NotificationWithAttemptsRecord[]> {
    return [...this.records.values()].filter(
      (record) => record.paymentId === paymentId,
    );
  }

  async listByRecipient(recipientId: string, page: number, limit: number) {
    const items = [...this.records.values()]
      .filter((record) => record.recipientId === recipientId)
      .sort(
        (a, b) =>
          b.createdAt.getTime() - a.createdAt.getTime() ||
          b.id.localeCompare(a.id),
      );
    return {
      items: items.slice((page - 1) * limit, (page - 1) * limit + limit),
      page,
      limit,
      totalItems: items.length,
      totalPages: items.length === 0 ? 0 : Math.ceil(items.length / limit),
    };
  }
}

class FakeSmsChannel implements SmsNotificationChannel {
  readonly channel = 'sms' as const;
  readonly requests: SmsNotificationRequest[] = [];
  shouldFail = false;
  retryable = true;
  errorCode = 'SMS_STUB_ALWAYS_FAIL';

  async send(
    request: SmsNotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    this.requests.push(request);
    if (this.shouldFail) {
      return {
        status: 'failed',
        channel: 'sms',
        errorCode: this.retryable ? this.errorCode : 'SMS_INVALID_RECIPIENT',
        errorMessage: this.retryable
          ? 'SMS stub is configured to always fail'
          : 'SMS recipient is invalid or unreachable',
        failedAt: NOW,
        retryable: this.retryable,
      };
    }
    return {
      status: 'sent',
      channel: 'sms',
      providerMessageId: `sms-${this.requests.length}`,
      deliveredAt: NOW,
    };
  }
}

class FakePushChannel implements PushNotificationChannel {
  readonly channel = 'push' as const;
  readonly requests: PushNotificationRequest[] = [];

  async send(
    request: PushNotificationRequest,
  ): Promise<NotificationDeliveryResult> {
    this.requests.push(request);
    return {
      status: 'sent',
      channel: 'push',
      providerMessageId: `push-${this.requests.length}`,
      deliveredAt: NOW,
    };
  }
}

class FakeLogger {
  readonly entries: Array<{
    level: 'info' | 'warn' | 'error';
    message: string;
    context: Record<string, unknown>;
  }> = [];

  info(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'info', message, context });
  }

  warn(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'warn', message, context });
  }

  error(message: string, context: Record<string, unknown>): void {
    this.entries.push({ level: 'error', message, context });
  }
}

function completedEnvelope(): Envelope<PaymentCompleted> {
  return {
    messageId: 'payment-completed:pay-1',
    type: 'payment.completed',
    version: 1,
    occurredAt: NOW.toISOString(),
    payload: {
      paymentId: 'pay-1',
      reference: 'PAY-1001',
      customerId: 'cust-1',
      total: '125.50',
      billerReference: 'BILL-99',
    },
  };
}

function failedEnvelope(): Envelope<PaymentFailed> {
  return {
    messageId: 'payment-failed:pay-2',
    type: 'payment.failed',
    version: 1,
    occurredAt: NOW.toISOString(),
    payload: {
      paymentId: 'pay-2',
      reference: 'PAY-1002',
      customerId: 'cust-2',
      total: '80.00',
      reason: 'Invalid meter number',
    },
  };
}

function unknownEnvelope(): Envelope<PaymentUnknown> {
  return {
    messageId: 'payment-unknown:pay-3',
    type: 'payment.unknown',
    version: 1,
    occurredAt: NOW.toISOString(),
    payload: {
      paymentId: 'pay-3',
      reference: 'PAY-1003',
      customerId: 'cust-3',
      total: '200.00',
      reason: 'BILLER_TIMEOUT',
    },
  };
}

async function loadService() {
  const module = await import('./payment-notification.service.js');
  const repository = new FakeNotificationRepository();
  const sms = new FakeSmsChannel();
  const push = new FakePushChannel();
  const logger = new FakeLogger();
  const service = new module.PaymentNotificationService(
    repository,
    sms,
    push,
    logger,
  );
  return { module, service, repository, sms, push, logger };
}

describe('PaymentNotificationService', () => {
  it('sends SMS and push notifications for a completed payment and persists attempts', async () => {
    const { service, repository, sms, push } = await loadService();

    await service.notify(completedEnvelope());

    expect(sms.requests).toHaveLength(1);
    expect(sms.requests[0]).toMatchObject({
      recipientId: 'cust-1',
      eventType: 'payment.completed',
      message:
        'PayLink: Payment PAY-1001 of 125.50 EGP completed. Biller ref: BILL-99.',
    });
    expect(push.requests).toHaveLength(1);
    expect(push.requests[0]).toMatchObject({
      recipientId: 'cust-1',
      eventType: 'payment.completed',
      title: 'Payment Completed',
      body: 'Payment PAY-1001 of 125.50 EGP succeeded.',
    });

    const records = await repository.findByPaymentId('pay-1');
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.channel).sort()).toEqual([
      'push',
      'sms',
    ]);
    for (const record of records) {
      expect(record).toMatchObject({
        recipientId: 'cust-1',
        paymentId: 'pay-1',
        eventType: 'payment.completed',
        messageId: 'payment-completed:pay-1',
        status: 'sent',
        attempts: 1,
      });
      expect(record.attemptsList).toHaveLength(1);
      expect(record.attemptsList[0]).toMatchObject({
        attemptNumber: 1,
        status: 'sent',
      });
    }
  });

  it('sends failed-payment notifications with a clear failure reason', async () => {
    const { service, sms, push } = await loadService();

    await service.notify(failedEnvelope());

    expect(sms.requests[0]?.message).toContain('Reason: Invalid meter number.');
    expect(sms.requests[0]?.message).toContain('PAY-1002');
    expect(push.requests[0]).toMatchObject({
      title: 'Payment Failed',
      body: 'Payment PAY-1002 of 80.00 EGP failed (Invalid meter number).',
    });
  });

  it('sends processing notifications for an UNKNOWN payment', async () => {
    const { service, repository, sms, push } = await loadService();

    await service.notify(unknownEnvelope());

    expect(sms.requests[0]).toMatchObject({
      eventType: 'payment.unknown',
      message:
        'PayLink: Payment PAY-1003 of 200.00 EGP is being processed. We will notify you once the biller confirms.',
    });
    expect(push.requests[0]).toMatchObject({
      eventType: 'payment.unknown',
      title: 'Payment Processing',
      body: 'Payment PAY-1003 of 200.00 EGP is being processed.',
    });

    const records = await repository.findByPaymentId('pay-3');
    expect(records.map((record) => record.templateCode).sort()).toEqual([
      'PAYMENT_UNKNOWN_PUSH',
      'PAYMENT_UNKNOWN_SMS',
    ]);
  });

  it('does not send duplicate notifications when the same message is delivered again', async () => {
    const { service, repository, sms, push } = await loadService();

    await service.notify(completedEnvelope());
    await service.notify(completedEnvelope());

    expect(sms.requests).toHaveLength(1);
    expect(push.requests).toHaveLength(1);
    const records = await repository.findByPaymentId('pay-1');
    expect(records).toHaveLength(2);
    expect(records.every((record) => record.attempts === 1)).toBe(true);
  });

  it('retries only failed channels and marks a notification undelivered after four total attempts', async () => {
    const { service, repository, sms, push, logger } = await loadService();
    sms.shouldFail = true;

    await expect(
      service.notify(completedEnvelope(), { retryCount: 0 }),
    ).rejects.toThrow(/Notification delivery failed/);
    expect(sms.requests).toHaveLength(1);
    expect(push.requests).toHaveLength(1);

    let records = await repository.findByPaymentId('pay-1');
    let smsRecord = records.find((record) => record.channel === 'sms');
    const pushRecord = records.find((record) => record.channel === 'push');
    expect(smsRecord).toMatchObject({ status: 'failed', attempts: 1 });
    expect(pushRecord).toMatchObject({ status: 'sent', attempts: 1 });

    for (const retryCount of [1, 2]) {
      await expect(
        service.notify(completedEnvelope(), { retryCount }),
      ).rejects.toThrow(/Notification delivery failed/);
      records = await repository.findByPaymentId('pay-1');
      smsRecord = records.find((record) => record.channel === 'sms');
      expect(smsRecord).toMatchObject({
        status: 'failed',
        attempts: retryCount + 1,
      });
    }
    expect(sms.requests).toHaveLength(3);
    expect(push.requests).toHaveLength(1);

    await expect(
      service.notify(completedEnvelope(), { retryCount: 3 }),
    ).resolves.toBeUndefined();
    expect(sms.requests).toHaveLength(4);
    expect(push.requests).toHaveLength(1);

    records = await repository.findByPaymentId('pay-1');
    smsRecord = records.find((record) => record.channel === 'sms');
    const afterPush = records.find((record) => record.channel === 'push');
    expect(smsRecord).toMatchObject({ status: 'undelivered', attempts: 4 });
    expect(afterPush).toMatchObject({ status: 'sent', attempts: 1 });
    expect(smsRecord?.attemptsList.map((attempt) => attempt.status)).toEqual([
      'failed',
      'failed',
      'failed',
      'failed',
    ]);
    expect(smsRecord?.attemptsList.map((attempt) => attempt.attemptNumber)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'error',
        message: 'payment.notification.undelivered',
      }),
    );
    expect(await repository.findByPaymentId('pay-1')).toEqual(
      expect.arrayContaining([expect.objectContaining({ channel: 'sms' })]),
    );
  });

  it('returns the retry stage and delay for retryable failures, then reconciles redelivery without resending', async () => {
    const { service, repository, sms, push } = await loadService();
    sms.shouldFail = true;

    const outcome = await service.deliver(completedEnvelope(), {
      retryCount: 0,
    });
    expect(outcome).toEqual({ retry: { stage: 1, delayMs: 60_000 } });
    expect(sms.requests).toHaveLength(1);
    expect(push.requests).toHaveLength(1);

    const reconciled = await service.deliver(completedEnvelope(), {
      retryCount: 0,
    });
    expect(reconciled).toEqual({ retry: { stage: 1, delayMs: 60_000 } });
    expect(sms.requests).toHaveLength(1);
    expect(push.requests).toHaveLength(1);

    const records = await repository.findByPaymentId('pay-1');
    const smsRecord = records.find((record) => record.channel === 'sms');
    expect(smsRecord).toMatchObject({ status: 'failed', attempts: 1 });
  });

  it('marks permanent SMS failures undelivered immediately without scheduling a retry', async () => {
    const { service, repository, sms, push } = await loadService();
    sms.shouldFail = true;
    sms.retryable = false;

    const outcome = await service.deliver(completedEnvelope(), {
      retryCount: 0,
    });
    expect(outcome).toEqual({});
    expect(sms.requests).toHaveLength(1);
    expect(push.requests).toHaveLength(1);

    const records = await repository.findByPaymentId('pay-1');
    const smsRecord = records.find((record) => record.channel === 'sms');
    expect(smsRecord).toMatchObject({
      status: 'undelivered',
      attempts: 1,
    });
    expect(smsRecord?.attemptsList[0]).toMatchObject({
      status: 'failed',
      errorCode: 'SMS_INVALID_RECIPIENT',
      errorMessage: 'SMS recipient is invalid or unreachable',
    });
    expect(records.find((record) => record.channel === 'push')).toMatchObject({
      status: 'sent',
      attempts: 1,
    });
  });

  it('validates the x-notification-retry-count header range and values', async () => {
    const { module } = await loadService();
    const headers = (value: unknown) =>
      value === undefined ? {} : { 'x-notification-retry-count': value };

    expect(module.parseNotificationRetryCount(undefined)).toBe(0);
    expect(module.parseNotificationRetryCount({})).toBe(0);
    expect(module.parseNotificationRetryCount(headers(0))).toBe(0);
    expect(module.parseNotificationRetryCount(headers('0'))).toBe(0);
    expect(module.parseNotificationRetryCount(headers(3))).toBe(3);
    expect(module.parseNotificationRetryCount(headers('2'))).toBe(2);

    for (const invalid of [-1, 4, 1.5, 'abc', '']) {
      if (invalid === '') {
        expect(module.parseNotificationRetryCount(headers(''))).toBe(0);
        continue;
      }
      expect(() => module.parseNotificationRetryCount(headers(invalid))).toThrow(
        /Invalid x-notification-retry-count/,
      );
    }
  });

  it('ignores unrelated event types without sending notifications', async () => {
    const { service, repository, sms, push, logger } = await loadService();
    const unrelated = {
      ...completedEnvelope(),
      messageId: 'requery-1',
      type: 'payment.requery',
    } as unknown as PaymentNotificationEnvelope;

    await expect(service.notify(unrelated)).resolves.toBeUndefined();

    expect(sms.requests).toEqual([]);
    expect(push.requests).toEqual([]);
    expect(await repository.findByPaymentId('pay-1')).toEqual([]);
    expect(logger.entries).toContainEqual(
      expect.objectContaining({
        level: 'warn',
        message: 'payment.notification.ignored',
      }),
    );
  });
});
