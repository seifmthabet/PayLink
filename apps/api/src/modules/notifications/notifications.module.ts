import { Module } from '@nestjs/common';
import { OutboxModule } from '../outbox/index.js';
import {
  EMAIL_NOTIFICATION_CHANNEL,
  PUSH_NOTIFICATION_CHANNEL,
  SMS_NOTIFICATION_CHANNEL,
} from './application/notification-channel.port.js';
import { NOTIFICATION_REPOSITORY } from './application/notification.repository.port.js';
import { PAYMENT_NOTIFICATION_LOGGER } from './application/payment-notification.port.js';
import { PaymentNotificationService } from './application/payment-notification.service.js';
import { DrizzleNotificationRepository } from './infrastructure/drizzle-notification.repository.js';
import { NestPaymentNotificationLogger } from './infrastructure/nest-payment-notification.logger.js';
import {
  NOTIFICATIONS_OPTIONS,
  readNotificationsOptions,
} from './infrastructure/notifications-options.js';
import { PaymentNotificationConsumer } from './infrastructure/payment-notification.consumer.js';
import { StubEmailChannelAdapter } from './infrastructure/stub-email.channel.js';
import { StubPushChannelAdapter } from './infrastructure/stub-push.channel.js';
import { StubSmsChannelAdapter } from './infrastructure/stub-sms.channel.js';

@Module({
  imports: [OutboxModule],
  providers: [
    {
      provide: NOTIFICATIONS_OPTIONS,
      useFactory: () => readNotificationsOptions(),
    },
    StubSmsChannelAdapter,
    StubEmailChannelAdapter,
    StubPushChannelAdapter,
    DrizzleNotificationRepository,
    NestPaymentNotificationLogger,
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
    {
      provide: PAYMENT_NOTIFICATION_LOGGER,
      useExisting: NestPaymentNotificationLogger,
    },
    {
      provide: PaymentNotificationService,
      useFactory: (
        repository: ConstructorParameters<typeof PaymentNotificationService>[0],
        sms: ConstructorParameters<typeof PaymentNotificationService>[1],
        push: ConstructorParameters<typeof PaymentNotificationService>[2],
        logger: ConstructorParameters<typeof PaymentNotificationService>[3],
      ) => new PaymentNotificationService(repository, sms, push, logger),
      inject: [
        NOTIFICATION_REPOSITORY,
        SMS_NOTIFICATION_CHANNEL,
        PUSH_NOTIFICATION_CHANNEL,
        PAYMENT_NOTIFICATION_LOGGER,
      ],
    },
    PaymentNotificationConsumer,
  ],
  exports: [
    SMS_NOTIFICATION_CHANNEL,
    EMAIL_NOTIFICATION_CHANNEL,
    PUSH_NOTIFICATION_CHANNEL,
    NOTIFICATION_REPOSITORY,
  ],
})
export class NotificationsModule {}
