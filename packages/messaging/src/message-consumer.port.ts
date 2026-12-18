import type { Envelope } from '@repo/contracts';
import { DomainValidationError } from '@repo/shared-kernel';
import type { PayloadValidator } from './envelope.validator.js';

/**
 * Thrown by a consumer handler when a message is permanently unprocessable
 * (business invariant violation, unsupported event version, etc.) and must be
 * dead-lettered immediately instead of retried.
 */
export class UnrecoverableMessageError extends DomainValidationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'UNRECOVERABLE_MESSAGE', details);
  }
}

/**
 * Structural deduplication contract satisfied by `ProcessedMessageStore` in the
 * outbox/inbox persistence layer without coupling shared messaging to modules.
 */
export interface MessageDeduplicationStore {
  processOnce<T>(
    input: {
      readonly consumerName: string;
      readonly messageId: string;
      readonly eventType: string;
    },
    work: (tx: unknown) => Promise<T>,
  ): Promise<
    | { readonly status: 'processed'; readonly result: T }
    | { readonly status: 'duplicate' }
  >;
}

export interface ConsumeOptions<TPayload = unknown> {
  readonly queue: string;
  readonly consumerName: string;
  readonly prefetch?: number;
  readonly maxRetries?: number;
  readonly retryDelayMs?: number;
  readonly maxRetryDelayMs?: number;
  readonly payloadSchema?: PayloadValidator<TPayload>;
  readonly deduplicationStore?: MessageDeduplicationStore;
  /**
   * Optional notification invoked when the underlying consumer channel closes
   * unexpectedly, allowing long-lived consumers to resubscribe.
   */
  readonly onSubscriptionClosed?: () => void;
}

export interface ConsumedMessageContext {
  readonly consumerName: string;
  readonly attempt: number;
  readonly headers: Readonly<Record<string, unknown>>;
  readonly transaction?: unknown;
}

export type MessageHandler<TPayload = unknown> = (
  envelope: Envelope<TPayload>,
  context: ConsumedMessageContext,
) => Promise<void>;

export interface ConsumerSubscription {
  cancel(): Promise<void>;
}

/**
 * Transport port for subscribing idempotent consumers to message queues.
 */
export interface MessageConsumer {
  consume<TPayload = unknown>(
    options: ConsumeOptions<TPayload>,
    handler: MessageHandler<TPayload>,
  ): Promise<ConsumerSubscription>;
}
