import { Injectable } from '@nestjs/common';
import type {
  Envelope,
  JobScheduler,
  ScheduleJobOptions,
} from '@repo/contracts';

export interface ScheduledJobRecord<T = unknown> {
  queue: string;
  job: Envelope<T>;
  options?: ScheduleJobOptions;
  scheduledAt: string;
}

/**
 * In-memory `JobScheduler` used in unit tests and local environments
 * without RabbitMQ.
 */
@Injectable()
export class InMemoryJobScheduler implements JobScheduler {
  private readonly jobs: ScheduledJobRecord[] = [];
  private readonly idempotencyKeys = new Set<string>();

  async schedule<T>(
    queue: string,
    job: Envelope<T>,
    options?: ScheduleJobOptions,
  ): Promise<void> {
    if (options?.idempotencyKey) {
      const scopedKey = `${queue}:${options.idempotencyKey}`;
      if (this.idempotencyKeys.has(scopedKey)) {
        return;
      }
      this.idempotencyKeys.add(scopedKey);
    }

    this.jobs.push({
      queue,
      job,
      ...(options ? { options } : {}),
      scheduledAt: new Date().toISOString(),
    });
  }

  getScheduledJobs(queue?: string): readonly ScheduledJobRecord[] {
    if (queue === undefined) {
      return this.jobs;
    }
    return this.jobs.filter((entry) => entry.queue === queue);
  }

  clear(): void {
    this.jobs.length = 0;
    this.idempotencyKeys.clear();
  }
}
