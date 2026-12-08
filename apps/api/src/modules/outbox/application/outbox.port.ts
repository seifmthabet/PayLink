import type { Envelope } from '@repo/contracts';

/**
 * Injection token for the transactional outbox writer.
 */
export const OUTBOX_WRITER = Symbol('OUTBOX_WRITER');

/**
 * Opaque handle for an active database transaction passed by the caller's
 * unit of work or repository adapter. Kept untyped so the application port
 * stays decoupled from Drizzle or any specific persistence driver.
 */
export type OutboxTransaction = unknown;

/**
 * Enqueues an event inside the caller's database transaction.
 *
 * The event only becomes visible to the relay after the transaction commits,
 * so a rollback drops the event together with the business change.
 */
export interface OutboxWriter {
  enqueue<T>(envelope: Envelope<T>, tx: OutboxTransaction): Promise<void>;
}

/**
 * Injection token for the relay-facing store. Not exported from the module:
 * only the relay may claim and acknowledge rows.
 */
export const OUTBOX_RELAY_STORE = Symbol('OUTBOX_RELAY_STORE');

export interface OutboxRecord {
  readonly id: string;
  readonly envelope: Envelope<unknown>;
  readonly attempts: number;
}

export interface OutboxRelayStore {
  /**
   * Leases up to `limit` due messages, skipping rows locked by other relays.
   * Each claimed row has its attempt counter incremented.
   */
  claimBatch(
    limit: number,
    leaseMs: number,
  ): Promise<readonly OutboxRecord[]>;

  markPublished(id: string): Promise<void>;

  markFailed(id: string, error: string, retryAt: Date): Promise<void>;
}

/**
 * Injection token for the relay tuning knobs.
 */
export const OUTBOX_RELAY_OPTIONS = Symbol('OUTBOX_RELAY_OPTIONS');

/**
 * Read-only view of publication state for the events of one payment. This is
 * outbox/RabbitMQ state: it says nothing about whether an end user received a
 * notification.
 */
export const OUTBOX_PAYMENT_EVENT_READ_PORT = Symbol(
  'OUTBOX_PAYMENT_EVENT_READ_PORT',
);

export interface PaymentEventPublicationView {
  readonly id: string;
  readonly eventType: string;
  readonly status: 'pending' | 'published';
  readonly attempts: number;
  readonly createdAt: Date;
  readonly publishedAt: Date | null;
  readonly lastPublishError: string | null;
}

export interface OutboxPaymentEventReadPort {
  /** Events whose payload carries this payment id, oldest first. */
  listForPayment(
    paymentId: string,
  ): Promise<readonly PaymentEventPublicationView[]>;
}

export interface OutboxRelayOptions {
  readonly batchSize: number;
  readonly pollIntervalMs: number;
  readonly leaseMs: number;
  readonly baseRetryDelayMs: number;
  readonly maxRetryDelayMs: number;
}
