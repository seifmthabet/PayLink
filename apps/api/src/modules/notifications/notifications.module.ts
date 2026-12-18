import { Module } from '@nestjs/common';
import {
  DrizzleNotificationRepository,
  NOTIFICATION_REPOSITORY,
  NOTIFICATIONS_OPTIONS,
  readNotificationsOptions,
  StubEmailChannelAdapter,
  StubPushChannelAdapter,
  StubSmsChannelAdapter,
} from '@repo/notifications';
import {
  EMAIL_NOTIFICATION_CHANNEL,
  PUSH_NOTIFICATION_CHANNEL,
  SMS_NOTIFICATION_CHANNEL,
} from './application/notification-channel.port.js';

/**
 * Thin API-side wiring kept for existing notification persistence tests and
 * shared notification type compatibility. The asynchronous delivery worker
 * (`notifications-worker`) owns the `notification.payment` consumer; the API
 * never registers `PaymentNotificationConsumer`.
 */
@Module({
  providers: [
    {
      provide: NOTIFICATIONS_OPTIONS,
      useFactory: () => readNotificationsOptions(),
    },
    StubSmsChannelAdapter,
    StubEmailChannelAdapter,
    StubPushChannelAdapter,
    DrizzleNotificationRepository,
    {
      provide: SMS_NOTIFICATION_CHANNEL,
      useExisting: StubSmsChannelAdapter,
    },
    {
      provide: EMAIL_NOTIFICATION_CHANNEL,
      useExisting: StubEmailChannelAdapter,
    },
    {
      provide: PUSH_NOTIFICATION_CHANNEL,
      useExisting: StubPushChannelAdapter,
    },
    {
      provide: NOTIFICATION_REPOSITORY,
      useExisting: DrizzleNotificationRepository,
    },
  ],
  exports: [
    SMS_NOTIFICATION_CHANNEL,
    EMAIL_NOTIFICATION_CHANNEL,
    PUSH_NOTIFICATION_CHANNEL,
    NOTIFICATION_REPOSITORY,
  ],
})
export class NotificationsModule {}
