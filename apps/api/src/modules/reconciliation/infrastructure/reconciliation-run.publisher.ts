import { Inject, Injectable } from '@nestjs/common';
import type { EventPublisher } from '@repo/contracts';
import { EVENT_PUBLISHER } from '../../../messaging/index.js';
import type { ReconciliationRunPublisher } from '../application/reconciliation-run.port.js';

@Injectable()
export class ReconciliationRunEventPublisher implements ReconciliationRunPublisher {
  constructor(
    @Inject(EVENT_PUBLISHER) private readonly events: EventPublisher,
  ) {}

  publish(
    envelope: Parameters<ReconciliationRunPublisher['publish']>[0],
  ): Promise<void> {
    return this.events.publish(envelope);
  }
}
