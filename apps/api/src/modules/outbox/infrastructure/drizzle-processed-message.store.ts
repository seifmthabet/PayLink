import { Inject, Injectable } from '@nestjs/common';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  MessageProcessingTransaction,
  ProcessMessageInput,
  ProcessMessageOutcome,
  ProcessedMessageStore,
} from '../application/processed-message.port.js';
import { processedMessages } from './processed-messages.schema.js';

@Injectable()
export class DrizzleProcessedMessageStore implements ProcessedMessageStore {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async processOnce<T>(
    input: ProcessMessageInput,
    work: (tx: MessageProcessingTransaction) => Promise<T>,
  ): Promise<ProcessMessageOutcome<T>> {
    const consumerName = input.consumerName.trim();
    const messageId = input.messageId.trim();
    const eventType = input.eventType.trim();

    if (!consumerName || !messageId || !eventType) {
      throw new DomainValidationError(
        'Processed message record requires consumerName, messageId, and eventType',
        'INVALID_PROCESSED_MESSAGE_INPUT',
      );
    }

    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(processedMessages)
        .values({
          consumerName,
          messageId,
          eventType,
        })
        .onConflictDoNothing({
          target: [processedMessages.consumerName, processedMessages.messageId],
        })
        .returning({ id: processedMessages.id });

      if (inserted.length === 0) {
        return { status: 'duplicate' } as const;
      }

      const result = await work(tx);
      return { status: 'processed', result } as const;
    });
  }
}
