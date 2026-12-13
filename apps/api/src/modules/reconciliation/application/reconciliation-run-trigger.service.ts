import { randomUUID } from 'node:crypto';
import type { Clock } from '@repo/shared-kernel';
import { RECONCILIATION_RUN_EVENT } from '@repo/contracts';
import type {
  ReconciliationRunReceipt,
  ReconciliationRunPublisher,
  ReconciliationRunTriggerInput,
} from './reconciliation-run.port.js';

export class ReconciliationRunTriggerService {
  constructor(
    private readonly publisher: ReconciliationRunPublisher,
    private readonly clock: Clock,
  ) {}

  async trigger(
    input: ReconciliationRunTriggerInput,
  ): Promise<ReconciliationRunReceipt> {
    const messageId =
      input.initiatedBy === 'SCHEDULED'
        ? `${RECONCILIATION_RUN_EVENT}:${input.businessDate}`
        : `${RECONCILIATION_RUN_EVENT}:admin:${randomUUID()}`;

    await this.publisher.publish({
      messageId,
      type: RECONCILIATION_RUN_EVENT,
      version: 1,
      occurredAt: this.clock.now().toISOString(),
      payload: input,
    });

    return {
      messageId,
      businessDate: input.businessDate,
      status: 'accepted',
    };
  }
}
