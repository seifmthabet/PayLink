import { Injectable } from '@nestjs/common';
import type { Envelope, EventPublisher } from '@repo/contracts';

/**
 * In-memory `EventPublisher` used in unit tests and local environments
 * without RabbitMQ.
 */
@Injectable()
export class InMemoryEventPublisher implements EventPublisher {
  private readonly events: Envelope<unknown>[] = [];

  async publish<T>(envelope: Envelope<T>): Promise<void> {
    this.events.push(envelope);
  }

  getPublishedEvents(): readonly Envelope<unknown>[] {
    return this.events;
  }

  clear(): void {
    this.events.length = 0;
  }
}
