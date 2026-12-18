import { Injectable } from '@nestjs/common';
import type { Envelope } from '@repo/contracts';
import type {
  ConsumeOptions,
  ConsumerSubscription,
  MessageConsumer,
  MessageHandler,
} from './message-consumer.port.js';

/**
 * No-op in-memory `MessageConsumer` used when `RABBITMQ_URL` is omitted.
 * Also exposes `dispatch` so unit/integration tests without a broker can
 * exercise registered handlers with the same deduplication contract.
 */
@Injectable()
export class InMemoryMessageConsumer implements MessageConsumer {
  private readonly handlers = new Map<
    string,
    Array<{
      options: ConsumeOptions<unknown>;
      handler: MessageHandler<unknown>;
    }>
  >();

  async consume<TPayload = unknown>(
    options: ConsumeOptions<TPayload>,
    handler: MessageHandler<TPayload>,
  ): Promise<ConsumerSubscription> {
    const entry = {
      options: options as ConsumeOptions<unknown>,
      handler: handler as MessageHandler<unknown>,
    };
    const existing = this.handlers.get(options.queue) ?? [];
    existing.push(entry);
    this.handlers.set(options.queue, existing);

    return {
      cancel: async () => {
        const list = this.handlers.get(options.queue);
        if (!list) {
          return;
        }
        const next = list.filter((item) => item !== entry);
        if (next.length === 0) {
          this.handlers.delete(options.queue);
        } else {
          this.handlers.set(options.queue, next);
        }
      },
    };
  }

  async dispatch<TPayload>(
    queue: string,
    envelope: Envelope<TPayload>,
  ): Promise<void> {
    const entries = this.handlers.get(queue) ?? [];
    for (const { options, handler } of entries) {
      if (options.deduplicationStore) {
        await options.deduplicationStore.processOnce(
          {
            consumerName: options.consumerName,
            messageId: envelope.messageId,
            eventType: envelope.type,
          },
          async (tx) => {
            await handler(envelope, {
              consumerName: options.consumerName,
              attempt: 0,
              headers: {},
              transaction: tx,
            });
          },
        );
      } else {
        await handler(envelope, {
          consumerName: options.consumerName,
          attempt: 0,
          headers: {},
        });
      }
    }
  }
}
