import type { NotificationChannel } from '../domain/notification.types.js';

export const SMS_NOTIFICATION_CHANNEL = Symbol('SMS_NOTIFICATION_CHANNEL');
export const EMAIL_NOTIFICATION_CHANNEL = Symbol('EMAIL_NOTIFICATION_CHANNEL');
export const PUSH_NOTIFICATION_CHANNEL = Symbol('PUSH_NOTIFICATION_CHANNEL');

interface BaseNotificationRequest {
  readonly recipientId: string;
  readonly notificationId?: string;
  readonly eventType?: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface SmsNotificationRequest extends BaseNotificationRequest {
  readonly phoneNumber?: string | null;
  readonly message: string;
}

export interface EmailNotificationRequest extends BaseNotificationRequest {
  readonly email?: string | null;
  readonly subject: string;
  readonly body: string;
}

export interface PushNotificationRequest extends BaseNotificationRequest {
  readonly deviceToken?: string | null;
  readonly title: string;
  readonly body: string;
}

export type NotificationDeliveryResult =
  | {
      readonly status: 'sent';
      readonly channel: NotificationChannel;
      readonly providerMessageId: string;
      readonly deliveredAt: Date;
    }
  | {
      readonly status: 'failed';
      readonly channel: NotificationChannel;
      readonly errorCode: string;
      readonly errorMessage: string;
      readonly failedAt: Date;
      readonly retryable: boolean;
    };

export interface SmsNotificationChannel {
  readonly channel: 'sms';
  send(request: SmsNotificationRequest): Promise<NotificationDeliveryResult>;
}

export interface EmailNotificationChannel {
  readonly channel: 'email';
  send(request: EmailNotificationRequest): Promise<NotificationDeliveryResult>;
}

export interface PushNotificationChannel {
  readonly channel: 'push';
  send(request: PushNotificationRequest): Promise<NotificationDeliveryResult>;
}
