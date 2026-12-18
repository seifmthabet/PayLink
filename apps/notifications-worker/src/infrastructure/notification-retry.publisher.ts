import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Envelope } from '@repo/contracts';
import {
  WAIT_QUEUE_PUBLISHER,
  type WaitQueuePublisher,
} from '@repo/messaging';
import {
  NOTIFICATION_ATTEMPT_HEADER,
  NOTIFICATION_RETRY_HEADER,
  PAYMENT_NOTIFICATION_LOGGER,
  type PaymentNotificationLogger,
  type PaymentNotificationPayload,
  type PaymentNotificationRetryDecision,
} from '@repo/notifications';

import type { NotificationsWorkerConfig } from '../config/worker.config.js';

export interface PublishNotificationRetryInput {
  readonly envelope: Envelope<PaymentNotificationPayload>;
  readonly retry: PaymentNotificationRetryDecision;
  readonly headers: Readonly<Record<string, unknown>>;
}

function safeErrorCode(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
  ) {
    return (error as { code: string }).code;
  }
  return 'NOTIFICATION_RETRY_PUBLISH_FAILED';
}

/**
 * Publishes delayed retry messages to the stage-specific RabbitMQ wait queues
 * using publisher confirms. The original main-queue message is only ACKed by
 * the consumer after `publish` resolves.
 */
@Injectable()
export class NotificationRetryPublisher implements OnModuleInit {
  private readonly config: NotificationsWorkerConfig;

  constructor(
    @Inject(WAIT_QUEUE_PUBLISHER)
    private readonly queuePublisher: WaitQueuePublisher,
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

  /**
   * Best-effort eager declaration of every configured wait queue. Publishing
   * also declares the selected queue lazily, so a broker that is still
   * reconnecting at startup cannot leave the worker broken.
   */
  async onModuleInit(): Promise<void> {
    for (let stage = 1; stage <= this.config.maxRetries; stage += 1) {
      const delayMs = this.config.retryDelaysMs[stage - 1];
      if (delayMs === undefined) {
        continue;
      }
      try {
        await this.queuePublisher.ensureNotificationWaitQueue(stage, delayMs);
      } catch {
        // RabbitMqClient reconnects in the background; publish() retries the
        // assertion lazily with a publisher confirm.
      }
    }
  }

  async publish(input: PublishNotificationRetryInput): Promise<void> {
    const { envelope, retry, headers } = input;
    const stage = retry.stage;
    const attempt = stage + 1;
    let queueName = `${'notification.payment'}.wait.${stage}.${retry.delayMs}`;

    try {
      queueName = await this.queuePublisher.ensureNotificationWaitQueue(
        stage,
        retry.delayMs,
      );
      const content = Buffer.from(JSON.stringify(envelope), 'utf8');
      const nextHeaders: Record<string, unknown> = {
        ...headers,
        [NOTIFICATION_RETRY_HEADER]: stage,
        [NOTIFICATION_ATTEMPT_HEADER]: attempt,
      };
      delete nextHeaders['x-retry-count'];
      delete nextHeaders['x-last-error'];

      await this.queuePublisher.sendToQueueWithConfirm(queueName, content, {
        persistent: true,
        contentType: 'application/json',
        contentEncoding: 'utf8',
        messageId: envelope.messageId,
        type: envelope.type,
        timestamp: Date.now(),
        headers: nextHeaders,
      });

      this.logger.warn('notification.retry_scheduled', {
        messageId: envelope.messageId,
        paymentId: envelope.payload.paymentId,
        retryStage: stage,
        attemptNumber: attempt,
        delayMs: retry.delayMs,
        waitQueue: queueName,
      });
    } catch (error) {
      this.logger.error('notification.retry_publish_failed', {
        messageId: envelope.messageId,
        paymentId: envelope.payload.paymentId,
        retryStage: stage,
        delayMs: retry.delayMs,
        waitQueue: queueName,
        errorCode: safeErrorCode(error),
      });
      throw error;
    }
  }
}
