import { SystemClock, type Clock } from '@repo/shared-kernel';
import type { NotificationDeliveryResult } from '../application/notification-channel.port.js';
import type { NotificationChannel } from '../domain/notification.types.js';

export interface RecordedStubAttempt<TRequest> {
  readonly request: TRequest;
  readonly result: NotificationDeliveryResult;
}

/**
 * Shared in-memory recorder for stub notification channels so tests can assert
 * deterministic message IDs, timestamps, and delivery/attempt logs without
 * duplicating bookkeeping across SMS, email, and push adapters.
 */
export class StubDeliveryRecorder<TRequest> {
  private sequence = 0;
  private readonly deliveries: RecordedStubAttempt<TRequest>[] = [];
  private readonly attempts: RecordedStubAttempt<TRequest>[] = [];

  constructor(
    private readonly channel: NotificationChannel,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  recordSuccess(request: TRequest): NotificationDeliveryResult {
    this.sequence += 1;
    const result: NotificationDeliveryResult = {
      status: 'sent',
      channel: this.channel,
      providerMessageId: `stub-${this.channel}-${this.sequence}`,
      deliveredAt: this.clock.now(),
    };
    const entry = { request, result };
    this.deliveries.push(entry);
    this.attempts.push(entry);
    return result;
  }

  recordFailure(
    request: TRequest,
    errorCode: string,
    errorMessage: string,
    retryable: boolean,
  ): NotificationDeliveryResult {
    const result: NotificationDeliveryResult = {
      status: 'failed',
      channel: this.channel,
      errorCode,
      errorMessage,
      failedAt: this.clock.now(),
      retryable,
    };
    this.attempts.push({ request, result });
    return result;
  }

  getDeliveries(): readonly RecordedStubAttempt<TRequest>[] {
    return [...this.deliveries];
  }

  getAttempts(): readonly RecordedStubAttempt<TRequest>[] {
    return [...this.attempts];
  }
}
