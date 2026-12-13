import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import {
  QUEUES,
  RECONCILIATION_RUN_EVENT,
  type ReconciliationRunRequested,
} from '@repo/contracts';
import {
  MESSAGE_CONSUMER,
  UnrecoverableMessageError,
  type ConsumerSubscription,
  type MessageConsumer,
} from '../../../messaging/index.js';
import {
  PROCESSED_MESSAGE_STORE,
  type ProcessedMessageStore,
} from '../../outbox/index.js';
import { ReconciliationRunWorker } from '../application/reconciliation-run.worker.js';
import { reconciliationRunRequestedSchema } from './reconciliation-run.schemas.js';

@Injectable()
export class ReconciliationRunConsumer
  implements OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(ReconciliationRunConsumer.name);
  private subscription?: ConsumerSubscription;

  constructor(
    @Inject(MESSAGE_CONSUMER) private readonly consumer: MessageConsumer,
    @Inject(PROCESSED_MESSAGE_STORE)
    private readonly processedMessages: ProcessedMessageStore,
    private readonly worker: ReconciliationRunWorker,
  ) {}

  async onModuleInit(): Promise<void> {
    this.subscription = await this.consumer.consume<ReconciliationRunRequested>(
      {
        queue: QUEUES.reconciliationRun,
        consumerName: 'reconciliation-run-worker',
        prefetch: 1,
        payloadSchema: reconciliationRunRequestedSchema,
        deduplicationStore: this.processedMessages,
      },
      async (envelope) => {
        if (
          envelope.type !== RECONCILIATION_RUN_EVENT ||
          envelope.version !== 1
        ) {
          throw new UnrecoverableMessageError(
            `Unsupported reconciliation event "${envelope.type}" version ${envelope.version}`,
          );
        }

        const result = await this.worker.execute(envelope.payload);
        this.logger.log(
          `Reconciliation run completed for ${result.businessDate}; ${result.outcomes.length} unknown payment(s) handled`,
        );
      },
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await this.subscription?.cancel();
    this.subscription = undefined;
  }
}
