import { Injectable } from '@nestjs/common';
import { EXCHANGES, type Envelope, type EventPublisher } from '@repo/contracts';
import { RabbitMqClient } from './rabbitmq.client.js';

/**
 * RabbitMQ-backed `EventPublisher` publishing domain envelopes to
 * `EXCHANGES.events` using `envelope.type` as the topic routing key.
 */
@Injectable()
export class RabbitMqEventPublisher implements EventPublisher {
  constructor(private readonly client: RabbitMqClient) {}

  async publish<T>(envelope: Envelope<T>): Promise<void> {
    const payload = Buffer.from(JSON.stringify(envelope), 'utf8');

    await this.client.publishWithConfirm(
      EXCHANGES.events,
      envelope.type,
      payload,
      {
        persistent: true,
        contentType: 'application/json',
        messageId: envelope.messageId,
        type: envelope.type,
      },
    );
  }
}
