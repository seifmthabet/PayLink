import { Module } from '@nestjs/common';
import { MessagingModule } from '../../messaging/index.js';
import {
  OUTBOX_PAYMENT_EVENT_READ_PORT,
  OUTBOX_RELAY_OPTIONS,
  OUTBOX_RELAY_STORE,
  OUTBOX_WRITER,
} from './application/outbox.port.js';
import { PROCESSED_MESSAGE_STORE } from './application/processed-message.port.js';
import { DrizzleOutboxStore } from './infrastructure/drizzle-outbox.store.js';
import { DrizzleProcessedMessageStore } from './infrastructure/drizzle-processed-message.store.js';
import { readOutboxRelayOptions } from './infrastructure/outbox-options.js';
import { OutboxRelay } from './infrastructure/outbox-relay.worker.js';

/**
 * Technical module for reliable messaging persistence (transactional outbox
 * and consumer processed-message deduplication).
 *
 * Producers inject `OUTBOX_WRITER` and enqueue inside their own transaction;
 * consumers inject `PROCESSED_MESSAGE_STORE` to deduplicate atomically inside
 * their processing transaction.
 */
@Module({
  imports: [MessagingModule],
  providers: [
    DrizzleOutboxStore,
    DrizzleProcessedMessageStore,
    {
      provide: OUTBOX_WRITER,
      useExisting: DrizzleOutboxStore,
    },
    {
      provide: OUTBOX_RELAY_STORE,
      useExisting: DrizzleOutboxStore,
    },
    {
      provide: PROCESSED_MESSAGE_STORE,
      useExisting: DrizzleProcessedMessageStore,
    },
    {
      provide: OUTBOX_PAYMENT_EVENT_READ_PORT,
      useExisting: DrizzleOutboxStore,
    },
    {
      provide: OUTBOX_RELAY_OPTIONS,
      useFactory: () => readOutboxRelayOptions(),
    },
    OutboxRelay,
  ],
  exports: [
    OUTBOX_WRITER,
    OUTBOX_PAYMENT_EVENT_READ_PORT,
    PROCESSED_MESSAGE_STORE,
  ],
})
export class OutboxModule {}
