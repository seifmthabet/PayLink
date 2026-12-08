/**
 * Injection token for the consumer-side processed-messages deduplication store.
 */
export const PROCESSED_MESSAGE_STORE = Symbol('PROCESSED_MESSAGE_STORE');

/**
 * Opaque database transaction handle passed to a consumer's application
 * handler so business writes commit or roll back atomically with the
 * processed-message record.
 */
export type MessageProcessingTransaction = unknown;

export interface ProcessMessageInput {
  readonly consumerName: string;
  readonly messageId: string;
  readonly eventType: string;
}

export type ProcessMessageOutcome<T = void> =
  | { readonly status: 'processed'; readonly result: T }
  | { readonly status: 'duplicate' };

/**
 * Claims `(consumerName, messageId)` inside a PostgreSQL transaction and runs
 * `work` only when the message has not yet been processed by that consumer.
 */
export interface ProcessedMessageStore {
  processOnce<T>(
    input: ProcessMessageInput,
    work: (tx: MessageProcessingTransaction) => Promise<T>,
  ): Promise<ProcessMessageOutcome<T>>;
}
