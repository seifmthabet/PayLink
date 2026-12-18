import type { Clock } from '@repo/shared-kernel';
import { StubEmailChannelAdapter } from './stub-email.channel.js';
import { StubPushChannelAdapter } from './stub-push.channel.js';
import { StubSmsChannelAdapter } from './stub-sms.channel.js';

function fixedClock(iso = '2026-12-09T12:00:00.000Z'): Clock {
  return {
    now: () => new Date(iso),
  };
}

describe('notification channel stubs', () => {
  it('sends SMS deterministically when alwaysFail is disabled', async () => {
    const adapter = new StubSmsChannelAdapter(
      { smsAlwaysFail: false },
      fixedClock(),
    );

    const first = await adapter.send({
      recipientId: 'cust-1',
      phoneNumber: '+201000000001',
      message: 'Payment completed',
      notificationId: 'notif-1',
      eventType: 'payment.completed',
    });
    const second = await adapter.send({
      recipientId: 'cust-2',
      phoneNumber: '+201000000002',
      message: 'Payment failed',
      notificationId: 'notif-2',
      eventType: 'payment.failed',
    });

    expect(first).toEqual({
      status: 'sent',
      channel: 'sms',
      providerMessageId: 'stub-sms-1',
      deliveredAt: new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(second).toEqual({
      status: 'sent',
      channel: 'sms',
      providerMessageId: 'stub-sms-2',
      deliveredAt: new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(adapter.getRecordedDeliveries()).toHaveLength(2);
  });

  it('deterministically fails every SMS send when configured with smsAlwaysFail', async () => {
    const adapter = new StubSmsChannelAdapter(
      { smsAlwaysFail: true },
      fixedClock(),
    );

    const results = await Promise.all([
      adapter.send({
        recipientId: 'cust-1',
        phoneNumber: '+201000000001',
        message: 'First message',
      }),
      adapter.send({
        recipientId: 'cust-1',
        phoneNumber: '+201000000001',
        message: 'Second message',
      }),
    ]);

    expect(results).toEqual([
      {
        status: 'failed',
        channel: 'sms',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
        errorMessage: 'SMS stub is configured to always fail',
        failedAt: new Date('2026-12-09T12:00:00.000Z'),
        retryable: true,
      },
      {
        status: 'failed',
        channel: 'sms',
        errorCode: 'SMS_STUB_ALWAYS_FAIL',
        errorMessage: 'SMS stub is configured to always fail',
        failedAt: new Date('2026-12-09T12:00:00.000Z'),
        retryable: true,
      },
    ]);
    expect(adapter.getRecordedDeliveries()).toEqual([]);
    expect(adapter.getRecordedAttempts()).toHaveLength(2);
  });

  it('can return a permanent SMS failure when smsFailureMode is permanent', async () => {
    const adapter = new StubSmsChannelAdapter(
      { smsAlwaysFail: true, smsFailureMode: 'permanent' },
      fixedClock(),
    );

    const result = await adapter.send({
      recipientId: 'cust-1',
      message: 'First message',
    });

    expect(result).toEqual({
      status: 'failed',
      channel: 'sms',
      errorCode: 'SMS_INVALID_RECIPIENT',
      errorMessage: 'SMS recipient is invalid or unreachable',
      failedAt: new Date('2026-12-09T12:00:00.000Z'),
      retryable: false,
    });
  });

  it('sends email notifications deterministically via StubEmailChannelAdapter', async () => {
    const adapter = new StubEmailChannelAdapter(fixedClock());

    const result = await adapter.send({
      recipientId: 'cust-1',
      email: 'customer@example.com',
      subject: 'PayLink Payment Receipt - PAY-1001',
      body: 'Your payment has been completed.',
      notificationId: 'notif-3',
      eventType: 'payment.completed',
    });

    expect(result).toEqual({
      status: 'sent',
      channel: 'email',
      providerMessageId: 'stub-email-1',
      deliveredAt: new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(adapter.getRecordedDeliveries()).toHaveLength(1);
  });

  it('sends push notifications deterministically via StubPushChannelAdapter', async () => {
    const adapter = new StubPushChannelAdapter(fixedClock());

    const result = await adapter.send({
      recipientId: 'cust-1',
      deviceToken: 'device-token-1',
      title: 'Payment Completed',
      body: 'Payment PAY-1001 of 125.50 EGP succeeded.',
      notificationId: 'notif-4',
      eventType: 'payment.completed',
    });

    expect(result).toEqual({
      status: 'sent',
      channel: 'push',
      providerMessageId: 'stub-push-1',
      deliveredAt: new Date('2026-12-09T12:00:00.000Z'),
    });
    expect(adapter.getRecordedDeliveries()).toHaveLength(1);
  });
});
