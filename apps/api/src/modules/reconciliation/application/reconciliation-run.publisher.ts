import { randomUUID } from 'node:crypto';
import {
  QUEUES,
  type Envelope,
  type JobScheduler,
  type ReconciliationRunJob,
} from '@repo/contracts';
import type { Clock } from '@repo/shared-kernel';

/**
 * Requests a reconciliation run by publishing one `reconciliation.run`
 * message to the durable RabbitMQ queue. The consumer executes the existing
 * `ReconciliationReportService` logic; this class only owns publication.
 */
export class ReconciliationRunPublisher {
  constructor(
    private readonly scheduler: JobScheduler,
    private readonly clock: Clock,
  ) {}

  async publish(businessDate: string, actorId?: string): Promise<void> {
    const envelope: Envelope<ReconciliationRunJob> = {
      messageId: `reconciliation-run:${businessDate}:${randomUUID()}`,
      type: 'reconciliation.run',
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: {
        businessDate,
        ...(actorId === undefined ? {} : { actorId }),
      },
    };

    await this.scheduler.schedule(QUEUES.reconciliation, envelope);
  }
}
