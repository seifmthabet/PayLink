import { Module } from '@nestjs/common';
import { MessagingModule } from '../../messaging/index.js';
import {
  OUTBOX_PAYMENT_EVENT_READ_PORT,
  OUTBOX_RELAY_OPTIONS,
  OUTBOX_RELAY_STORE,
  OUTBOX_WRITER,
} from './application/outbox.port.js';
import { DrizzleOutboxStore } from './infrastructure/drizzle-outbox.store.js';
import { readOutboxRelayOptions } from './infrastructure/outbox-options.js';
import { OutboxRelay } from './infrastructure/outbox-relay.worker.js';

/**
 * Technical module for the transactional outbox.
 *
 * Producers inject `OUTBOX_WRITER` and enqueue inside their own transaction;
 * the relay publishes committed rows through the shared `EVENT_PUBLISHER`.
 */
@Module({
  imports: [MessagingModule],
  providers: [
    DrizzleOutboxStore,
    {
      provide: OUTBOX_WRITER,
      useExisting: DrizzleOutboxStore,
    },
    {
      provide: OUTBOX_RELAY_STORE,
      useExisting: DrizzleOutboxStore,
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
  exports: [OUTBOX_WRITER, OUTBOX_PAYMENT_EVENT_READ_PORT],
})
export class OutboxModule {}
