import { Injectable } from '@nestjs/common';
import {
  EXCHANGES,
  type Envelope,
  type JobScheduler,
  type ScheduleJobOptions,
} from '@repo/contracts';
import { DomainValidationError } from '../common/errors/domain.error.js';
import { RabbitMqClient } from './rabbitmq.client.js';

/**
 * RabbitMQ-backed `JobScheduler` supporting immediate delivery via
 * `EXCHANGES.jobs` and delayed delivery via RabbitMQ TTL + dead-letter routing.
 */
@Injectable()
export class RabbitMqJobScheduler implements JobScheduler {
  constructor(private readonly client: RabbitMqClient) {}

  async schedule<T>(
    queue: string,
    job: Envelope<T>,
    options?: ScheduleJobOptions,
  ): Promise<void> {
    const delayMs = options?.delayMs;
    if (delayMs !== undefined && (!Number.isInteger(delayMs) || delayMs < 0)) {
      throw new DomainValidationError(
        `delayMs must be a non-negative integer, got ${String(delayMs)}`,
        'INVALID_DELAY',
      );
    }

    const payload = Buffer.from(JSON.stringify(job), 'utf8');
    const publishOptions = {
      persistent: true,
      contentType: 'application/json',
      messageId: job.messageId,
      type: job.type,
      ...(options?.idempotencyKey
        ? { headers: { 'x-idempotency-key': options.idempotencyKey } }
        : {}),
    };

    if (delayMs !== undefined && delayMs > 0) {
      const delayQueue = await this.client.ensureDelayQueue(queue, delayMs);
      await this.client.sendToQueueWithConfirm(
        delayQueue,
        payload,
        publishOptions,
      );
      return;
    }

    await this.client.publishWithConfirm(
      EXCHANGES.jobs,
      queue,
      payload,
      publishOptions,
    );
  }
}
