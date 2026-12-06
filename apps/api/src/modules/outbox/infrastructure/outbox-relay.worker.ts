import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import type { EventPublisher } from '@repo/contracts';
import {
  EVENT_PUBLISHER,
  MESSAGING_HEALTH,
  type MessagingHealth,
} from '../../../messaging/index.js';
import {
  OUTBOX_RELAY_OPTIONS,
  OUTBOX_RELAY_STORE,
  type OutboxRecord,
  type OutboxRelayOptions,
  type OutboxRelayStore,
} from '../application/outbox.port.js';

/**
 * Polls the outbox and publishes claimed events with at-least-once delivery.
 *
 * Rows are leased before publishing (`FOR UPDATE SKIP LOCKED` + `available_at`
 * bump), so several API instances can run the relay safely. A crash after
 * publish but before `markPublished` republishes after the lease expires;
 * consumers must therefore deduplicate on `messageId`.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlightPromise?: Promise<void>;
  private stopped = false;

  constructor(
    @Inject(OUTBOX_RELAY_STORE) private readonly store: OutboxRelayStore,
    @Inject(EVENT_PUBLISHER) private readonly publisher: EventPublisher,
    @Inject(MESSAGING_HEALTH) private readonly messagingHealth: MessagingHealth,
    @Inject(OUTBOX_RELAY_OPTIONS) private readonly options: OutboxRelayOptions,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;

    if (!this.messagingHealth.isEnabled()) {
      return;
    }

    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.pollIntervalMs);
    this.timer.unref?.();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    await this.inFlightPromise;
  }

  async tick(): Promise<void> {
    if (this.inFlightPromise || this.stopped) {
      return;
    }

    this.inFlightPromise = this.runOnce()
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.warn(`Outbox relay sweep failed: ${errorMessage(error)}`);
      })
      .finally(() => {
        this.inFlightPromise = undefined;
      });

    await this.inFlightPromise;
  }

  /**
   * Publishes one claimed batch. Returns how many messages were attempted;
   * exposed for tests and for a future explicit `POST /outbox/flush` hook.
   */
  async runOnce(): Promise<number> {
    const batch = await this.store.claimBatch(
      this.options.batchSize,
      this.options.leaseMs,
    );

    let attempted = 0;
    for (const record of batch) {
      if (this.stopped) {
        break;
      }
      attempted += 1;
      await this.publishRecord(record);
    }

    return attempted;
  }

  nextAttemptAt(attempts: number): Date {
    const exponent = Math.max(attempts - 1, 0);
    const delay = Math.min(
      this.options.baseRetryDelayMs * 2 ** exponent,
      this.options.maxRetryDelayMs,
    );

    return new Date(Date.now() + delay);
  }

  private async publishRecord(record: OutboxRecord): Promise<void> {
    try {
      await this.publisher.publish(record.envelope);
      await this.store.markPublished(record.id);
    } catch (error) {
      const message = errorMessage(error);
      this.logger.warn(
        `Outbox message ${record.envelope.messageId} failed (attempt ${record.attempts}): ${message}`,
      );

      try {
        await this.store.markFailed(
          record.id,
          message,
          this.nextAttemptAt(record.attempts),
        );
      } catch (storeError) {
        this.logger.error(
          `Could not record outbox failure for ${record.envelope.messageId}: ${errorMessage(storeError)}`,
        );
      }
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
