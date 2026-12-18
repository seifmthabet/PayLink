import {
  Injectable,
  Logger,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { Envelope } from '@repo/contracts';
import type { Channel, ConsumeMessage } from 'amqplib';
import { DomainValidationError } from '@repo/shared-kernel';
import {
  InvalidEnvelopeError,
  parseAndValidateEnvelope,
} from './envelope.validator.js';
import {
  UnrecoverableMessageError,
  type ConsumeOptions,
  type ConsumedMessageContext,
  type ConsumerSubscription,
  type MessageConsumer,
  type MessageHandler,
} from './message-consumer.port.js';
import { RabbitMqClient } from './rabbitmq.client.js';

interface ActiveSubscription {
  channel: Channel;
  consumerTag: string;
  closed: boolean;
  cancel: () => Promise<void>;
}

const MAX_ERROR_HEADER_LENGTH = 500;

function readRetryCount(headers: Record<string, unknown> | undefined): number {
  const raw = headers?.['x-retry-count'];
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0) {
      return parsed;
    }
  }
  return 0;
}

function isUnrecoverableError(error: unknown): boolean {
  return (
    error instanceof InvalidEnvelopeError ||
    error instanceof UnrecoverableMessageError ||
    error instanceof DomainValidationError
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * RabbitMQ-backed `MessageConsumer` providing:
 * - Separate consumer channels with configurable `prefetch` and manual ACK (`noAck: false`)
 * - Runtime `Envelope` validation (rejecting malformed payloads straight to DLQ)
 * - Atomic DB-backed deduplication via `MessageDeduplicationStore`
 * - Bounded delayed retries via per-delay TTL queues (`<queue>.retry.delay.<ms>`)
 * - Dead-letter routing (`nack(..., false, false)`) without requeue loops
 */
@Injectable()
export class RabbitMqMessageConsumer
  implements MessageConsumer, OnApplicationShutdown
{
  private readonly logger = new Logger(RabbitMqMessageConsumer.name);
  private readonly activeSubscriptions = new Set<ActiveSubscription>();
  private readonly inFlight = new Set<Promise<void>>();
  private stopped = false;

  constructor(private readonly client: RabbitMqClient) {}

  async consume<TPayload = unknown>(
    options: ConsumeOptions<TPayload>,
    handler: MessageHandler<TPayload>,
  ): Promise<ConsumerSubscription> {
    const defaults = this.client.getConsumerDefaults();
    const prefetch = options.prefetch ?? defaults.prefetch;
    if (!Number.isInteger(prefetch) || prefetch <= 0) {
      throw new DomainValidationError(
        `prefetch must be a positive integer, got ${String(prefetch)}`,
        'INVALID_PREFETCH',
      );
    }

    const channel = await this.client.createConsumerChannel(prefetch);
    const subscription: ActiveSubscription = {
      channel,
      consumerTag: '',
      closed: false,
      cancel: async () => {
        if (subscription.closed) {
          return;
        }
        subscription.closed = true;
        this.activeSubscriptions.delete(subscription);
        try {
          if (subscription.consumerTag) {
            await channel.cancel(subscription.consumerTag);
          }
        } catch (error) {
          this.logger.warn(
            `Failed to cancel consumer ${options.consumerName}: ${errorMessage(error)}`,
          );
        }
        await this.awaitInFlight();
        try {
          await channel.close();
        } catch (error) {
          this.logger.warn(
            `Failed to close consumer channel for ${options.consumerName}: ${errorMessage(error)}`,
          );
        }
      },
    };

    channel.on('close', () => {
      const wasClosed = subscription.closed;
      subscription.closed = true;
      this.activeSubscriptions.delete(subscription);
      if (!wasClosed) {
        try {
          options.onSubscriptionClosed?.();
        } catch (error) {
          this.logger.warn(
            `Subscription-closed callback failed for ${options.consumerName}: ${errorMessage(error)}`,
          );
        }
      }
    });

    const { consumerTag } = await channel.consume(
      options.queue,
      (msg) => {
        if (!msg) {
          return;
        }
        const task = this.handleDelivery(channel, msg, options, handler).finally(
          () => {
            this.inFlight.delete(task);
          },
        );
        this.inFlight.add(task);
        return task;
      },
      { noAck: false },
    );

    subscription.consumerTag = consumerTag;
    this.activeSubscriptions.add(subscription);

    return {
      cancel: () => subscription.cancel(),
    };
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    const subscriptions = [...this.activeSubscriptions];
    await Promise.allSettled(subscriptions.map((sub) => sub.cancel()));
    await this.awaitInFlight();
  }

  private async awaitInFlight(): Promise<void> {
    if (this.inFlight.size === 0) {
      return;
    }
    await Promise.allSettled(this.inFlight);
  }

  private async handleDelivery<TPayload>(
    channel: Channel,
    msg: ConsumeMessage,
    options: ConsumeOptions<TPayload>,
    handler: MessageHandler<TPayload>,
  ): Promise<void> {
    if (this.stopped) {
      return;
    }

    let envelope: Envelope<TPayload>;
    try {
      envelope = parseAndValidateEnvelope(msg.content, options.payloadSchema);
    } catch (error) {
      this.logger.warn(
        `Rejecting malformed message on queue "${options.queue}" (${options.consumerName}) to DLQ: ${errorMessage(error)}`,
      );
      this.safeNackToDlq(channel, msg);
      return;
    }

    const headers = (msg.properties.headers ?? {}) as Record<string, unknown>;
    const attempt = readRetryCount(headers);
    const context: ConsumedMessageContext = {
      consumerName: options.consumerName,
      attempt,
      headers,
    };

    try {
      if (options.deduplicationStore) {
        const outcome = await options.deduplicationStore.processOnce(
          {
            consumerName: options.consumerName,
            messageId: envelope.messageId,
            eventType: envelope.type,
          },
          async (tx) => {
            await handler(envelope, { ...context, transaction: tx });
          },
        );

        if (outcome.status === 'duplicate') {
          this.logger.debug(
            `Skipping duplicate message "${envelope.messageId}" for consumer "${options.consumerName}"`,
          );
        }
      } else {
        await handler(envelope, context);
      }

      channel.ack(msg);
    } catch (error) {
      await this.handleProcessingError(
        channel,
        msg,
        envelope,
        attempt,
        options,
        error,
      );
    }
  }

  private async handleProcessingError<TPayload>(
    channel: Channel,
    msg: ConsumeMessage,
    envelope: Envelope<TPayload>,
    attempt: number,
    options: ConsumeOptions<TPayload>,
    error: unknown,
  ): Promise<void> {
    if (isUnrecoverableError(error)) {
      this.logger.warn(
        `Rejecting unrecoverable message "${envelope.messageId}" (${options.consumerName}) to DLQ: ${errorMessage(error)}`,
      );
      this.safeNackToDlq(channel, msg);
      return;
    }

    const defaults = this.client.getConsumerDefaults();
    const maxRetries = options.maxRetries ?? defaults.maxRetries;
    if (attempt >= maxRetries) {
      this.logger.error(
        `Exhausted ${maxRetries} retries for message "${envelope.messageId}" (${options.consumerName}); routing to DLQ: ${errorMessage(error)}`,
      );
      this.safeNackToDlq(channel, msg);
      return;
    }

    const baseDelayMs = options.retryDelayMs ?? defaults.retryDelayMs;
    const maxDelayMs = options.maxRetryDelayMs ?? defaults.maxRetryDelayMs;
    const delayMs = Math.min(baseDelayMs * 2 ** attempt, maxDelayMs);

    try {
      const delayQueue = await this.client.ensureRetryDelayQueue(
        options.queue,
        delayMs,
      );
      await this.client.sendToQueueWithConfirm(delayQueue, msg.content, {
        persistent: true,
        contentType: msg.properties.contentType ?? 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
        headers: {
          ...msg.properties.headers,
          'x-retry-count': attempt + 1,
          'x-last-error': errorMessage(error).slice(0, MAX_ERROR_HEADER_LENGTH),
        },
      });
      channel.ack(msg);
    } catch (retryPublishError) {
      this.logger.error(
        `Failed to schedule retry for message "${envelope.messageId}" (${options.consumerName}); routing to DLQ: ${errorMessage(retryPublishError)}`,
      );
      this.safeNackToDlq(channel, msg);
    }
  }

  private safeNackToDlq(channel: Channel, msg: ConsumeMessage): void {
    try {
      channel.nack(msg, false, false);
    } catch (nackError) {
      this.logger.warn(
        `Failed to nack message to DLQ: ${errorMessage(nackError)}`,
      );
    }
  }
}
