import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DrizzleNotificationRepository,
  NOTIFICATION_DELIVERY_SERVICE,
  NOTIFICATION_REPOSITORY,
  NOTIFICATIONS_OPTIONS,
  PAYMENT_NOTIFICATION_LOGGER,
  PaymentNotificationService,
  PUSH_NOTIFICATION_CHANNEL,
  readNotificationsOptions,
  SMS_NOTIFICATION_CHANNEL,
  StubPushChannelAdapter,
  StubSmsChannelAdapter,
} from '@repo/notifications';

import type { NotificationsWorkerConfig } from './config/worker.config.js';
import { NotificationDeliveryConsumer } from './infrastructure/notification-delivery.consumer.js';
import { NotificationDeliveryLogger } from './infrastructure/notification-delivery-logger.js';
import { NotificationRetryPublisher } from './infrastructure/notification-retry.publisher.js';
import { WorkerHealthController } from './infrastructure/worker-health.controller.js';

@Module({
  controllers: [WorkerHealthController],
  providers: [
    {
      provide: NOTIFICATIONS_OPTIONS,
      useFactory: () => readNotificationsOptions(),
    },
    StubSmsChannelAdapter,
    StubPushChannelAdapter,
    DrizzleNotificationRepository,
    {
      provide: SMS_NOTIFICATION_CHANNEL,
      useExisting: StubSmsChannelAdapter,
    },
    {
      provide: PUSH_NOTIFICATION_CHANNEL,
      useExisting: StubPushChannelAdapter,
    },
    {
      provide: NOTIFICATION_REPOSITORY,
      useExisting: DrizzleNotificationRepository,
    },
    NotificationDeliveryLogger,
    {
      provide: PAYMENT_NOTIFICATION_LOGGER,
      useExisting: NotificationDeliveryLogger,
    },
    {
      provide: PaymentNotificationService,
      inject: [
        NOTIFICATION_REPOSITORY,
        SMS_NOTIFICATION_CHANNEL,
        PUSH_NOTIFICATION_CHANNEL,
        PAYMENT_NOTIFICATION_LOGGER,
        ConfigService,
      ],
      useFactory: (
        repository,
        sms,
        push,
        logger,
        configService: ConfigService,
      ) => {
        const config = configService.get<NotificationsWorkerConfig>(
          'notificationsWorker',
        );
        return new PaymentNotificationService(repository, sms, push, logger, {
          maxRetries: config?.maxRetries ?? 3,
          retryDelaysMs: config?.retryDelaysMs ?? [
            60_000, 300_000, 900_000,
          ],
        });
      },
    },
    {
      provide: NOTIFICATION_DELIVERY_SERVICE,
      useExisting: PaymentNotificationService,
    },
    NotificationRetryPublisher,
    NotificationDeliveryConsumer,
  ],
})
export class NotificationsWorkerModule {}
