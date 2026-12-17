import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
  PaymentUnknown,
} from '@repo/contracts';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import {
  renderNotificationFromEnvelope,
  type NotificationEventType,
} from '../domain/notification-templates.js';
import type { NotificationChannel } from '../domain/notification.types.js';
import type {
  NotificationDeliveryResult,
  PushNotificationChannel,
  SmsNotificationChannel,
} from './notification-channel.port.js';
import type {
  NotificationRecord,
  NotificationRepository,
} from './notification.repository.port.js';
import type { PaymentNotificationLogger } from './payment-notification.port.js';

export const NOTIFICATION_MAX_ATTEMPTS = 3;
const PAYMENT_NOTIFICATION_CHANNELS = ['sms', 'push'] as const;

export type PaymentNotificationPayload =
  PaymentCompleted | PaymentFailed | PaymentUnknown;

/**
 * Turns payment outcome events into customer SMS and push notifications.
 *
 * The service is invoked only by the asynchronous `notification.payment`
 * consumer, so payment processing never waits for delivery. Duplicate message
 * deliveries are ignored through the processed-message store and, as a second
 * guard, through existing notification records (unique per messageId +
 * channel). Failed channels are retried up to three attempts and then marked
 * `undelivered`.
 */
export class PaymentNotificationService {
  constructor(
    private readonly repository: NotificationRepository,
    private readonly sms: SmsNotificationChannel,
    private readonly push: PushNotificationChannel,
    private readonly logger: PaymentNotificationLogger,
  ) {}

  async notify(envelope: Envelope<PaymentNotificationPayload>): Promise<void> {
    if (!isPaymentNotificationEvent(envelope.type)) {
      this.logger.warn('payment.notification.ignored', {
        messageId: envelope.messageId,
        eventType: envelope.type,
        reason: 'UNSUPPORTED_EVENT',
      });
      return;
    }

    const payload = envelope.payload;
    const existing = await this.repository.findByPaymentId(payload.paymentId);
    let shouldRetry = false;

    for (const channel of PAYMENT_NOTIFICATION_CHANNELS) {
      const current = existing.find(
        (record) =>
          record.messageId === envelope.messageId && record.channel === channel,
      );

      if (
        current &&
        (current.status === 'sent' || current.status === 'undelivered')
      ) {
        continue;
      }

      const rendered = renderNotificationFromEnvelope(envelope, channel);
      const notification =
        current ??
        (await this.createNotification(
          envelope,
          channel,
          rendered.templateCode,
          rendered.title,
          rendered.message,
          payload,
        ));

      const result = await this.send(channel, notification, rendered, envelope);
      const attemptNumber = notification.attempts + 1;

      if (result.status === 'sent') {
        await this.repository.recordAttempt({
          notificationId: notification.id,
          attemptNumber,
          channel,
          status: 'sent',
          providerMessageId: result.providerMessageId,
          attemptedAt: result.deliveredAt,
          nextNotificationStatus: 'sent',
        });
        this.logger.info('payment.notification.sent', {
          notificationId: notification.id,
          paymentId: payload.paymentId,
          messageId: envelope.messageId,
          channel,
          attempt: attemptNumber,
          providerMessageId: result.providerMessageId,
        });
        continue;
      }

      const undelivered = attemptNumber >= NOTIFICATION_MAX_ATTEMPTS;
      await this.repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber,
        channel,
        status: 'failed',
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        attemptedAt: result.failedAt,
        nextNotificationStatus: undelivered ? 'undelivered' : 'failed',
      });

      if (undelivered) {
        this.logger.error('payment.notification.undelivered', {
          notificationId: notification.id,
          paymentId: payload.paymentId,
          messageId: envelope.messageId,
          channel,
          attempt: attemptNumber,
          errorCode: result.errorCode,
        });
      } else {
        this.logger.warn('payment.notification.delivery_failed', {
          notificationId: notification.id,
          paymentId: payload.paymentId,
          messageId: envelope.messageId,
          channel,
          attempt: attemptNumber,
          errorCode: result.errorCode,
        });
        shouldRetry = true;
      }
    }

    if (shouldRetry) {
      throw new Error(
        `Notification delivery failed for message "${envelope.messageId}"; retry required.`,
      );
    }
  }

  private async createNotification(
    envelope: Envelope<PaymentNotificationPayload>,
    channel: NotificationChannel,
    templateCode: string,
    title: string,
    message: string,
    payload: PaymentNotificationPayload,
  ): Promise<NotificationRecord> {
    const params: Record<string, unknown> = {
      reference: payload.reference,
      total: payload.total,
    };
    if ('reason' in payload && payload.reason?.trim()) {
      params.reason = payload.reason.trim();
    }
    if ('billerReference' in payload && payload.billerReference?.trim()) {
      params.billerReference = payload.billerReference.trim();
    }

    try {
      return await this.repository.create({
        recipientId: payload.customerId,
        paymentId: payload.paymentId,
        eventType: envelope.type,
        messageId: envelope.messageId,
        templateCode,
        channel,
        title,
        message,
        params,
      });
    } catch (error) {
      if (error instanceof ConflictDomainError) {
        const records = await this.repository.findByPaymentId(
          payload.paymentId,
        );
        const existing = records.find(
          (record) =>
            record.messageId === envelope.messageId &&
            record.channel === channel,
        );
        if (existing) {
          return existing;
        }
      }
      throw error;
    }
  }

  private send(
    channel: NotificationChannel,
    notification: NotificationRecord,
    rendered: { readonly title: string; readonly message: string },
    envelope: Envelope<PaymentNotificationPayload>,
  ): Promise<NotificationDeliveryResult> {
    if (channel === 'sms') {
      return this.sms.send({
        recipientId: notification.recipientId,
        notificationId: notification.id,
        eventType: envelope.type,
        message: rendered.message,
      });
    }

    return this.push.send({
      recipientId: notification.recipientId,
      notificationId: notification.id,
      eventType: envelope.type,
      title: rendered.title,
      body: rendered.message,
    });
  }
}

function isPaymentNotificationEvent(
  type: string,
): type is NotificationEventType {
  return (
    type === 'payment.completed' ||
    type === 'payment.failed' ||
    type === 'payment.unknown'
  );
}
