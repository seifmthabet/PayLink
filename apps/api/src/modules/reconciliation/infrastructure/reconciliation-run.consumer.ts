import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { QUEUES, type ReconciliationRunJob } from '@repo/contracts';
import { z } from 'zod';

import {
  MESSAGE_CONSUMER,
  type ConsumerSubscription,
  type MessageConsumer,
} from '../../../messaging/index.js';
import {
  PROCESSED_MESSAGE_STORE,
  type ProcessedMessageStore,
} from '../../outbox/index.js';
import { ReconciliationReportService } from '../application/reconciliation-report.service.js';

const STARTUP_RETRY_MS = 1_000;

const reconciliationRunPayloadSchema = z.object({
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  actorId: z.string().trim().min(1).max(200).optional(),
});

/**
 * Broker-driven reconciliation worker. Consumes `reconciliation.run` from the
 * durable `reconciliation.run` queue, delegates to the existing
 * `ReconciliationReportService`, and acknowledges only after the result and
 * differences are committed. Duplicate deliveries of one message are skipped
 * atomically through `messaging.processed_messages`; repeated runs for the same
 * date are independently idempotent in the persistence layer.
 */
@Injectable()
export class ReconciliationRunConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(ReconciliationRunConsumer.name);
  private subscription: ConsumerSubscription | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;

  constructor(
    @Inject(MESSAGE_CONSUMER) private readonly consumer: MessageConsumer,
    @Inject(PROCESSED_MESSAGE_STORE)
    private readonly processedMessages: ProcessedMessageStore,
    private readonly reports: ReconciliationReportService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.subscribe();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    await this.subscription?.cancel();
  }

  private async subscribe(): Promise<void> {
    if (this.stopped || this.subscription) {
      return;
    }

    try {
      this.subscription = await this.consumer.consume<ReconciliationRunJob>(
        {
          queue: QUEUES.reconciliation,
          consumerName: 'reconciliation-run',
          prefetch: 1,
          payloadSchema: reconciliationRunPayloadSchema,
          deduplicationStore: this.processedMessages,
        },
        async (envelope) => {
          const actorId = envelope.payload.actorId ?? 'system:reconciliation-run';
          await this.reports.reconcileDate(envelope.payload.businessDate, {
            actorId,
            actorType: 'SYSTEM',
          });
        },
      );
    } catch (error) {
      if (this.stopped) {
        return;
      }
      this.logger.warn(
        `Could not subscribe to ${QUEUES.reconciliation}: ${error instanceof Error ? error.message : String(error)}; retrying`,
      );
      this.retryTimer = setTimeout(() => {
        this.retryTimer = undefined;
        void this.subscribe();
      }, STARTUP_RETRY_MS);
      this.retryTimer.unref?.();
    }
  }
}
