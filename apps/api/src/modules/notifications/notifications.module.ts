import { Module } from '@nestjs/common';
import {
  EMAIL_NOTIFICATION_CHANNEL,
  PUSH_NOTIFICATION_CHANNEL,
  SMS_NOTIFICATION_CHANNEL,
} from './application/notification-channel.port.js';
import { NOTIFICATION_REPOSITORY } from './application/notification.repository.port.js';
import { DrizzleNotificationRepository } from './infrastructure/drizzle-notification.repository.js';
import {
  NOTIFICATIONS_OPTIONS,
  readNotificationsOptions,
} from './infrastructure/notifications-options.js';
import { StubEmailChannelAdapter } from './infrastructure/stub-email.channel.js';
import { StubPushChannelAdapter } from './infrastructure/stub-push.channel.js';
import { StubSmsChannelAdapter } from './infrastructure/stub-sms.channel.js';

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
