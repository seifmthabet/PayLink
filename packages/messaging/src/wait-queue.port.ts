import type { Options } from 'amqplib';

/**
 * Narrow transport port for publishing confirmed delayed-retry messages to
 * dedicated notification wait queues without exposing the concrete RabbitMQ
 * client to application consumers.
 */
export interface WaitQueuePublisher {
  ensureNotificationWaitQueue(stage: number, delayMs: number): Promise<string>;
  sendToQueueWithConfirm(
    queue: string,
    content: Buffer,
    options: Options.Publish,
  ): Promise<void>;
}

export const WAIT_QUEUE_PUBLISHER = Symbol('WAIT_QUEUE_PUBLISHER');
