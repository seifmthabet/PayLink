import {
  Inject,
  Injectable,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Envelope } from '@repo/contracts';
import {
  MESSAGE_CONSUMER,
  type ConsumeOptions,
  type ConsumedMessageContext,
  type ConsumerSubscription,
  type MessageConsumer,
} from '@repo/messaging';
import {
  NOTIFICATION_DELIVERY_SERVICE,
  PAYMENT_NOTIFICATION_LOGGER,
  parseNotificationRetryCount,
  type NotificationDeliveryServicePort,
  type PaymentNotificationLogger,
  type PaymentNotificationPayload,
} from '@repo/notifications';
import { QUEUES } from '@repo/contracts';
import { DomainError } from '@repo/shared-kernel';
import { z } from 'zod';

import type { NotificationsWorkerConfig } from '../config/worker.config.js';
import { NotificationRetryPublisher } from './notification-retry.publisher.js';

const STARTUP_RETRY_MS = 1_000;
const CONSUMER_NAME = 'notifications-worker';

const paymentNotificationPayloadSchema = z.object({
  paymentId: z.string().trim().min(1),
  reference: z.string().trim().min(1),
  customerId: z.string().trim().min(1),
  total: z.string().trim().min(1),
  reason: z.string().optional(),
  billerReference: z.string().optional(),
  failureCode: z.string().optional(),
});

function errorCode(error: unknown): string {
  if (error instanceof DomainError) {
    return error.code;
  }
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return 'WORKER_PROCESSING_FAILED';
}

/**
 * Sole consumer of `notification.payment`. The notification rows and their
 * attempt log are the idempotency authority; this worker intentionally does
 * not use `messaging.processed_messages`, because intentional retries reuse
 * the same `messageId` after a wait-queue round trip.
 */
@Injectable()
export class NotificationDeliveryConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly config: NotificationsWorkerConfig;
  private subscription: ConsumerSubscription | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private everSubscribed = false;

  constructor(
    @Inject(MESSAGE_CONSUMER) private readonly consumer: MessageConsumer,
    @Inject(NOTIFICATION_DELIVERY_SERVICE)
    private readonly deliveryService: NotificationDeliveryServicePort,
    private readonly retryPublisher: NotificationRetryPublisher,
    @Inject(PAYMENT_NOTIFICATION_LOGGER)
    private readonly logger: PaymentNotificationLogger,
    configService: ConfigService,
  ) {
    this.config =
      configService.get<NotificationsWorkerConfig>('notificationsWorker') ?? {
        port: 3001,
        prefetch: 5,
        maxRetries: 3,
        retryDelaysMs: [60_000, 300_000, 900_000],
      };
  }

  async onModuleInit(): Promise<void> {
    await this.subscribe();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    const subscription = this.subscription;
    this.subscription = undefined;
    await subscription?.cancel();
  }

  private async subscribe(): Promise<void> {
    if (this.stopped || this.subscription) {
      return;
    }

    const options: ConsumeOptions<PaymentNotificationPayload> = {
      queue: QUEUES.notification,
      consumerName: CONSUMER_NAME,
      prefetch: this.config.prefetch,
      payloadSchema: paymentNotificationPayloadSchema,
      onSubscriptionClosed: () => {
        this.handleSubscriptionClosed();
      },
    };

    try {
      this.subscription = await this.consumer.consume<PaymentNotificationPayload>(
        options,
        async (envelope, context) => {
          await this.handleMessage(envelope, context);
        },
      );
      const wasReconnect = this.everSubscribed;
      this.everSubscribed = true;
      this.logger.info(
        wasReconnect
          ? 'notification.consumer.reconnected'
          : 'notification.consumer.connected',
        {
          queue: QUEUES.notification,
          consumerName: CONSUMER_NAME,
          prefetch: this.config.prefetch,
        },
      );
    } catch (error) {
      if (this.stopped) {
        return;
      }
      this.logger.warn('notification.consumer.subscribe_failed', {
        queue: QUEUES.notification,
        consumerName: CONSUMER_NAME,
        errorCode: errorCode(error),
      });
      this.scheduleSubscribeRetry();
    }
  }

  private handleSubscriptionClosed(): void {
    if (this.stopped) {
      return;
    }
    this.subscription = undefined;
    this.logger.warn('notification.consumer.subscription_lost', {
      queue: QUEUES.notification,
      consumerName: CONSUMER_NAME,
      prefetch: this.config.prefetch,
    });
    this.scheduleSubscribeRetry();
  }

  private scheduleSubscribeRetry(): void {
    if (this.stopped || this.retryTimer) {
      return;
    }
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.subscribe();
    }, STARTUP_RETRY_MS);
    this.retryTimer.unref?.();
  }

  private async handleMessage(
    envelope: Envelope<PaymentNotificationPayload>,
    context: ConsumedMessageContext,
  ): Promise<void> {
    let retryCount: number;
    try {
      retryCount = parseNotificationRetryCount(
        context.headers,
        this.config.maxRetries,
      );
    } catch (error) {
      this.logger.warn('notification.invalid_message', {
        queue: QUEUES.notification,
        messageId: envelope.messageId,
        eventType: envelope.type,
        reason: errorCode(error),
      });
      throw error;
    }

    this.logger.info('notification.message_received', {
      messageId: envelope.messageId,
      eventType: envelope.type,
      paymentId: envelope.payload.paymentId,
      reference: envelope.payload.reference,
      attemptHeader: retryCount,
      queue: QUEUES.notification,
    });

    let outcome;
    try {
      outcome = await this.deliveryService.deliver(envelope, { retryCount });
    } catch (error) {
      this.logger.error('notification.persistence_failed', {
        messageId: envelope.messageId,
        paymentId: envelope.payload.paymentId,
        operation: 'deliver',
        errorCode: errorCode(error),
      });
      throw error;
    }

    if (outcome.retry) {
      await this.retryPublisher.publish({
        envelope,
        retry: outcome.retry,
        headers: context.headers,
      });
    }
  }
}
