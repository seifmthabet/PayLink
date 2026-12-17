import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
  PaymentUnknown,
} from '@repo/contracts';
import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type {
  NotificationChannel,
  RenderedNotification,
} from './notification.types.js';

export interface NotificationEventPayloadMap {
  'payment.completed': PaymentCompleted;
  'payment.failed': PaymentFailed;
  'payment.unknown': PaymentUnknown;
}

export type NotificationEventType = keyof NotificationEventPayloadMap;

export interface NotificationTemplate<
  TEvent extends NotificationEventType = NotificationEventType,
> {
  readonly templateCode: string;
  readonly eventType: TEvent;
  readonly channel: NotificationChannel;
  render(payload: NotificationEventPayloadMap[TEvent]): RenderedNotification;
}

type EventTemplatesRegistry = {
  readonly [TEvent in NotificationEventType]: Readonly<
    Record<NotificationChannel, NotificationTemplate<TEvent>>
  >;
};

function formatBillerRefSuffix(billerReference?: string): string {
  const trimmed = billerReference?.trim();
  return trimmed ? ` Biller ref: ${trimmed}.` : '';
}

function formatFailureReasonSuffix(reason?: string): string {
  const trimmed = reason?.trim();
  return trimmed ? ` Reason: ${trimmed}.` : '';
}

export const NOTIFICATION_TEMPLATES: EventTemplatesRegistry = {
  'payment.completed': {
    sms: {
      templateCode: 'PAYMENT_COMPLETED_SMS',
      eventType: 'payment.completed',
      channel: 'sms',
      render: (payload) => ({
        templateCode: 'PAYMENT_COMPLETED_SMS',
        eventType: 'payment.completed',
        channel: 'sms',
        title: 'Payment Completed',
        message: `PayLink: Payment ${payload.reference} of ${payload.total} EGP completed.${formatBillerRefSuffix(payload.billerReference)}`,
      }),
    },
    email: {
      templateCode: 'PAYMENT_COMPLETED_EMAIL',
      eventType: 'payment.completed',
      channel: 'email',
      render: (payload) => ({
        templateCode: 'PAYMENT_COMPLETED_EMAIL',
        eventType: 'payment.completed',
        channel: 'email',
        title: `PayLink Payment Receipt - ${payload.reference}`,
        message: `Your payment ${payload.reference} for ${payload.total} EGP has been completed.${payload.billerReference?.trim() ? ` Biller reference: ${payload.billerReference.trim()}.` : ''}`,
      }),
    },
    push: {
      templateCode: 'PAYMENT_COMPLETED_PUSH',
      eventType: 'payment.completed',
      channel: 'push',
      render: (payload) => ({
        templateCode: 'PAYMENT_COMPLETED_PUSH',
        eventType: 'payment.completed',
        channel: 'push',
        title: 'Payment Completed',
        message: `Payment ${payload.reference} of ${payload.total} EGP succeeded.`,
      }),
    },
  },
  'payment.failed': {
    sms: {
      templateCode: 'PAYMENT_FAILED_SMS',
      eventType: 'payment.failed',
      channel: 'sms',
      render: (payload) => ({
        templateCode: 'PAYMENT_FAILED_SMS',
        eventType: 'payment.failed',
        channel: 'sms',
        title: 'Payment Failed',
        message: `PayLink: Payment ${payload.reference} of ${payload.total} EGP failed.${formatFailureReasonSuffix(payload.reason)} Any held funds have been released.`,
      }),
    },
    email: {
      templateCode: 'PAYMENT_FAILED_EMAIL',
      eventType: 'payment.failed',
      channel: 'email',
      render: (payload) => ({
        templateCode: 'PAYMENT_FAILED_EMAIL',
        eventType: 'payment.failed',
        channel: 'email',
        title: `PayLink Payment Failed - ${payload.reference}`,
        message: `Your payment ${payload.reference} for ${payload.total} EGP failed.${formatFailureReasonSuffix(payload.reason)} Any held funds have been released to your wallet.`,
      }),
    },
    push: {
      templateCode: 'PAYMENT_FAILED_PUSH',
      eventType: 'payment.failed',
      channel: 'push',
      render: (payload) => {
        const trimmedReason = payload.reason?.trim();
        return {
          templateCode: 'PAYMENT_FAILED_PUSH',
          eventType: 'payment.failed',
          channel: 'push',
          title: 'Payment Failed',
          message: `Payment ${payload.reference} of ${payload.total} EGP failed${trimmedReason ? ` (${trimmedReason})` : ''}.`,
        };
      },
    },
  },
  'payment.unknown': {
    sms: {
      templateCode: 'PAYMENT_UNKNOWN_SMS',
      eventType: 'payment.unknown',
      channel: 'sms',
      render: (payload) => ({
        templateCode: 'PAYMENT_UNKNOWN_SMS',
        eventType: 'payment.unknown',
        channel: 'sms',
        title: 'Payment Processing',
        message: `PayLink: Payment ${payload.reference} of ${payload.total} EGP is being processed. We will notify you once the biller confirms.`,
      }),
    },
    email: {
      templateCode: 'PAYMENT_UNKNOWN_EMAIL',
      eventType: 'payment.unknown',
      channel: 'email',
      render: (payload) => ({
        templateCode: 'PAYMENT_UNKNOWN_EMAIL',
        eventType: 'payment.unknown',
        channel: 'email',
        title: `PayLink Payment Processing - ${payload.reference}`,
        message: `Your payment ${payload.reference} for ${payload.total} EGP is being processed. We will notify you once the biller confirms the final outcome.`,
      }),
    },
    push: {
      templateCode: 'PAYMENT_UNKNOWN_PUSH',
      eventType: 'payment.unknown',
      channel: 'push',
      render: (payload) => ({
        templateCode: 'PAYMENT_UNKNOWN_PUSH',
        eventType: 'payment.unknown',
        channel: 'push',
        title: 'Payment Processing',
        message: `Payment ${payload.reference} of ${payload.total} EGP is being processed.`,
      }),
    },
  },
};

function isKnownEventType(eventType: string): eventType is NotificationEventType {
  return Object.prototype.hasOwnProperty.call(NOTIFICATION_TEMPLATES, eventType);
}

export function findNotificationTemplatesForEvent(
  eventType: string,
): readonly NotificationTemplate[] {
  if (!isKnownEventType(eventType)) {
    return [];
  }

  return Object.values(NOTIFICATION_TEMPLATES[eventType]);
}

export function getNotificationTemplatesForEvent(
  eventType: string,
): readonly NotificationTemplate[] {
  const templates = findNotificationTemplatesForEvent(eventType);

  if (templates.length === 0) {
    throw new EntityNotFoundError(
      `No notification templates registered for event "${eventType}".`,
      'NOTIFICATION_TEMPLATE_NOT_FOUND',
      { eventType },
    );
  }

  return templates;
}

export function findNotificationTemplate(
  eventType: string,
  channel: NotificationChannel,
): NotificationTemplate | undefined {
  if (!isKnownEventType(eventType)) {
    return undefined;
  }

  return NOTIFICATION_TEMPLATES[eventType][channel];
}

export function getNotificationTemplate(
  eventType: string,
  channel: NotificationChannel,
): NotificationTemplate {
  const template = findNotificationTemplate(eventType, channel);

  if (!template) {
    throw new EntityNotFoundError(
      `No "${channel}" notification template registered for event "${eventType}".`,
      'NOTIFICATION_TEMPLATE_NOT_FOUND',
      { eventType, channel },
    );
  }

  return template;
}

export function renderNotificationFromEnvelope(
  envelope: Envelope<PaymentCompleted | PaymentFailed | PaymentUnknown>,
  channel: NotificationChannel,
): RenderedNotification {
  const template = getNotificationTemplate(envelope.type, channel);
  return template.render(
    envelope.payload as PaymentCompleted & PaymentFailed & PaymentUnknown,
  );
}
