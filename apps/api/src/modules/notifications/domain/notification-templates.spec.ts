import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
} from '@repo/contracts';
import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import {
  NOTIFICATION_TEMPLATES,
  findNotificationTemplate,
  findNotificationTemplatesForEvent,
  getNotificationTemplate,
  getNotificationTemplatesForEvent,
  renderNotificationFromEnvelope,
} from './notification-templates.js';

describe('notification templates', () => {
  it('defines templates keyed by payment.completed and payment.failed events', () => {
    expect(Object.keys(NOTIFICATION_TEMPLATES).sort()).toEqual([
      'payment.completed',
      'payment.failed',
    ]);

    const completedTemplates =
      getNotificationTemplatesForEvent('payment.completed');
    expect(completedTemplates.map((template) => template.channel).sort()).toEqual([
      'email',
      'push',
      'sms',
    ]);

    const failedTemplates = getNotificationTemplatesForEvent('payment.failed');
    expect(failedTemplates.map((template) => template.channel).sort()).toEqual([
      'email',
      'push',
      'sms',
    ]);
  });

  it('retrieves a template by event type and channel', () => {
    const smsTemplate = getNotificationTemplate('payment.completed', 'sms');
    expect(smsTemplate.templateCode).toBe('PAYMENT_COMPLETED_SMS');
    expect(smsTemplate.eventType).toBe('payment.completed');
    expect(smsTemplate.channel).toBe('sms');

    expect(findNotificationTemplate('unknown.event', 'sms')).toBeUndefined();
    expect(findNotificationTemplatesForEvent('unknown.event')).toEqual([]);
  });

  it('throws EntityNotFoundError when retrieving templates for an unknown event', () => {
    expect(() =>
      getNotificationTemplatesForEvent('payment.unknown_event'),
    ).toThrow(EntityNotFoundError);

    expect(() => getNotificationTemplate('payment.unknown_event', 'sms')).toThrow(
      EntityNotFoundError,
    );
  });

  it('renders SMS, email, and push notifications from a PaymentCompleted envelope', () => {
    const envelope: Envelope<PaymentCompleted> = {
      messageId: 'payment-completed:pay-1',
      type: 'payment.completed',
      version: 1,
      occurredAt: '2026-12-09T12:00:00.000Z',
      payload: {
        paymentId: 'pay-1',
        reference: 'PAY-1001',
        customerId: 'cust-1',
        total: '125.50',
        billerReference: 'BILL-99',
      },
    };

    const sms = renderNotificationFromEnvelope(envelope, 'sms');
    expect(sms).toEqual({
      templateCode: 'PAYMENT_COMPLETED_SMS',
      eventType: 'payment.completed',
      channel: 'sms',
      title: 'Payment Completed',
      message:
        'PayLink: Payment PAY-1001 of 125.50 EGP completed. Biller ref: BILL-99.',
    });

    const email = renderNotificationFromEnvelope(envelope, 'email');
    expect(email.templateCode).toBe('PAYMENT_COMPLETED_EMAIL');
    expect(email.title).toContain('PAY-1001');
    expect(email.message).toContain('125.50 EGP');
    expect(email.message).toContain('BILL-99');

    const push = renderNotificationFromEnvelope(envelope, 'push');
    expect(push.templateCode).toBe('PAYMENT_COMPLETED_PUSH');
    expect(push.title).toBe('Payment Completed');
    expect(push.message).toContain('PAY-1001');
    expect(push.message).toContain('125.50 EGP');
  });

  it('renders notifications from a PaymentFailed envelope with and without a reason', () => {
    const withReason: Envelope<PaymentFailed> = {
      messageId: 'payment-failed:pay-2',
      type: 'payment.failed',
      version: 1,
      occurredAt: '2026-12-09T12:05:00.000Z',
      payload: {
        paymentId: 'pay-2',
        reference: 'PAY-1002',
        customerId: 'cust-1',
        total: '80.00',
        reason: 'Invalid meter number',
      },
    };

    const smsWithReason = renderNotificationFromEnvelope(withReason, 'sms');
    expect(smsWithReason).toEqual({
      templateCode: 'PAYMENT_FAILED_SMS',
      eventType: 'payment.failed',
      channel: 'sms',
      title: 'Payment Failed',
      message:
        'PayLink: Payment PAY-1002 of 80.00 EGP failed. Reason: Invalid meter number. Any held funds have been released.',
    });

    const withoutReason: Envelope<PaymentFailed> = {
      ...withReason,
      payload: {
        paymentId: 'pay-3',
        reference: 'PAY-1003',
        customerId: 'cust-1',
        total: '50.00',
      },
    };

    const pushWithoutReason = renderNotificationFromEnvelope(
      withoutReason,
      'push',
    );
    expect(pushWithoutReason.message).toBe(
      'Payment PAY-1003 of 50.00 EGP failed.',
    );
  });
});
