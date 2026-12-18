import type {
  Envelope,
  PaymentCompleted,
  PaymentFailed,
  PaymentUnknown,
} from '@repo/contracts';
import {
  ConflictDomainError,
  DomainValidationError,
} from '@repo/shared-kernel';

import {
  renderNotificationFromEnvelope,
  type NotificationEventType,
} from '../domain/notification-templates.js';
import type { NotificationChannel } from '../domain/notification.types.js';
import type {
  NotificationDeliveryResult,
  PushNotificationChannel,
  SmsNotificationChannel,
} from './notification-channel.port.js';
import type {
  NotificationAttemptDecision,
  NotificationRecord,
  NotificationRepository,
  NotificationSkipReason,
} from './notification.repository.port.js';
import type { PaymentNotificationLogger } from './payment-notification.port.js';

export const NOTIFICATION_MAX_RETRIES = 3;
export const NOTIFICATION_RETRY_DELAYS_MS = [
  60_000, 300_000, 900_000,
] as const;
export const NOTIFICATION_RETRY_HEADER = 'x-notification-retry-count';
export const NOTIFICATION_ATTEMPT_HEADER = 'x-notification-attempt';
export const PAYMENT_NOTIFICATION_CHANNELS = ['sms', 'push'] as const;
export const NOTIFICATION_DELIVERY_SERVICE = Symbol(
  'NOTIFICATION_DELIVERY_SERVICE',
);

export type PaymentNotificationPayload =
  PaymentCompleted | PaymentFailed | PaymentUnknown;

export interface PaymentNotificationRetryPolicy {
  readonly maxRetries: number;
  readonly retryDelaysMs: readonly number[];
}

export const DEFAULT_PAYMENT_NOTIFICATION_RETRY_POLICY: PaymentNotificationRetryPolicy =
  {
    maxRetries: NOTIFICATION_MAX_RETRIES,
    retryDelaysMs: NOTIFICATION_RETRY_DELAYS_MS,
  };

export interface PaymentNotificationDeliveryOptions {
  readonly retryCount?: number;
}

export interface PaymentNotificationRetryDecision {
  readonly stage: number;
  readonly delayMs: number;
}

export interface PaymentNotificationDeliveryOutcome {
  readonly retry?: PaymentNotificationRetryDecision;
}

/**
 * Narrow application-service port consumed by the worker adapter so the
 * consumer depends on the delivery contract rather than a concrete class.
 */
export interface NotificationDeliveryServicePort {
  deliver(
    envelope: Envelope<PaymentNotificationPayload>,
    options?: PaymentNotificationDeliveryOptions,
  ): Promise<PaymentNotificationDeliveryOutcome>;
}

interface ChannelDeliveryOutcome {
  readonly retryStage?: number;
}

function sanitizeErrorCode(code: unknown): string {
  if (typeof code === 'string') {
    const normalized = code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_.-]/g, '_')
      .slice(0, 64);
    if (normalized.length > 0) {
      return normalized;
    }
  }
  return 'NOTIFICATION_DELIVERY_FAILED';
}

function sanitizeErrorMessage(message: unknown): string {
  if (typeof message === 'string') {
    const trimmed = message.trim().slice(0, 200);
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return 'Notification delivery failed';
}

function validateRetryPolicy(policy: PaymentNotificationRetryPolicy): void {
  if (!Number.isInteger(policy.maxRetries) || policy.maxRetries < 0) {
    throw new DomainValidationError(
      `Notification maxRetries must be a non-negative integer, got ${String(policy.maxRetries)}`,
      'INVALID_NOTIFICATION_RETRY_POLICY',
    );
  }
  if (policy.retryDelaysMs.length !== policy.maxRetries) {
    throw new DomainValidationError(
      `Notification retryDelaysMs must contain exactly ${policy.maxRetries} values, got ${policy.retryDelaysMs.length}`,
      'INVALID_NOTIFICATION_RETRY_POLICY',
    );
  }
  for (const delayMs of policy.retryDelaysMs) {
    if (!Number.isInteger(delayMs) || delayMs <= 0) {
      throw new DomainValidationError(
        `Notification retry delay must be a positive integer, got ${String(delayMs)}`,
        'INVALID_NOTIFICATION_RETRY_POLICY',
      );
    }
  }
}

/**
 * Reads and validates the notification retry header (`x-notification-retry-count`).
 * Missing or blank headers mean the initial attempt (`0`). Values must be
 * integers in the inclusive range `0..maxRetries`; malformed values are
 * rejected so they can be dead-lettered rather than retried indefinitely.
 */
export function parseNotificationRetryCount(
  headers: Readonly<Record<string, unknown>> | undefined,
  maxRetries = NOTIFICATION_MAX_RETRIES,
): number {
  if (!Number.isInteger(maxRetries) || maxRetries < 0) {
    throw new DomainValidationError(
      `Invalid notification maxRetries ${String(maxRetries)}.`,
      'INVALID_NOTIFICATION_RETRY_POLICY',
    );
  }

  const raw = headers?.[NOTIFICATION_RETRY_HEADER];
  if (raw === undefined || raw === null) {
    return 0;
  }

  let parsed: number;
  if (typeof raw === 'number') {
    parsed = raw;
  } else if (typeof raw === 'string') {
    if (raw.trim().length === 0) {
      return 0;
    }
    parsed = Number(raw.trim());
  } else {
    throw new DomainValidationError(
      `Invalid ${NOTIFICATION_RETRY_HEADER} header; expected an integer between 0 and ${maxRetries}.`,
      'INVALID_NOTIFICATION_RETRY_COUNT',
    );
  }

  if (!Number.isInteger(parsed) || parsed < 0 || parsed > maxRetries) {
    throw new DomainValidationError(
      `Invalid ${NOTIFICATION_RETRY_HEADER} header value ${String(raw)}; expected an integer between 0 and ${maxRetries}.`,
      'INVALID_NOTIFICATION_RETRY_COUNT',
    );
  }

  return parsed;
}

/**
 * Turns payment outcome events into customer SMS and push notifications.
 *
 * An event is attempted once initially and then retried up to `maxRetries`
 * times (1 initial + 3 retries = 4 total attempts by default). Retryable
 * failures are persisted as `failed` and reported back to the caller, which
 * schedules the next wait-queue stage. Permanent failures and exhausted
 * retries move straight to terminal `undelivered`. Terminal rows are never
 * overwritten, and only non-terminal channels are sent on each retry.
 */
export class PaymentNotificationService {
  private readonly retryPolicy: PaymentNotificationRetryPolicy;

  constructor(
    private readonly repository: NotificationRepository,
    private readonly sms: SmsNotificationChannel,
    private readonly push: PushNotificationChannel,
    private readonly logger: PaymentNotificationLogger,
    retryPolicy: PaymentNotificationRetryPolicy = DEFAULT_PAYMENT_NOTIFICATION_RETRY_POLICY,
  ) {
    validateRetryPolicy(retryPolicy);
    this.retryPolicy = retryPolicy;
  }

  async deliver(
    envelope: Envelope<PaymentNotificationPayload>,
    options: PaymentNotificationDeliveryOptions = {},
  ): Promise<PaymentNotificationDeliveryOutcome> {
    if (!isPaymentNotificationEvent(envelope.type)) {
      this.logger.warn('payment.notification.ignored', {
        messageId: envelope.messageId,
        eventType: envelope.type,
        reason: 'UNSUPPORTED_EVENT',
      });
      return {};
    }

    const retryCount = options.retryCount ?? 0;
    if (
      !Number.isInteger(retryCount) ||
      retryCount < 0 ||
      retryCount > this.retryPolicy.maxRetries
    ) {
      throw new DomainValidationError(
        `Invalid notification retry count ${String(retryCount)}; expected an integer between 0 and ${this.retryPolicy.maxRetries}.`,
        'INVALID_NOTIFICATION_RETRY_COUNT',
      );
    }

    const payload = envelope.payload;
    const existing = await this.repository.findByPaymentId(payload.paymentId);
    const retryStages: number[] = [];

    for (const channel of PAYMENT_NOTIFICATION_CHANNELS) {
      const current = existing.find(
        (record) =>
          record.messageId === envelope.messageId && record.channel === channel,
      );

      if (
        current &&
        (current.status === 'sent' || current.status === 'undelivered')
      ) {
        this.logger.info('notification.duplicate_skipped', {
          notificationId: current.id,
          messageId: envelope.messageId,
          paymentId: payload.paymentId,
          channel,
          retryHeader: retryCount,
          persistedAttempts: current.attempts,
          status: current.status,
        });
        continue;
      }

      const rendered = renderNotificationFromEnvelope(envelope, channel);
      let notification: NotificationRecord | undefined = current;
      if (!notification) {
        try {
          notification = await this.createNotification(
            envelope,
            channel,
            rendered.templateCode,
            rendered.title,
            rendered.message,
            payload,
          );
        } catch (error) {
          if (!(error instanceof ConflictDomainError)) {
            throw error;
          }
          const reloaded = await this.repository.findByPaymentId(
            payload.paymentId,
          );
          notification = reloaded.find(
            (record) =>
              record.messageId === envelope.messageId &&
              record.channel === channel,
          );
          if (!notification) {
            throw error;
          }
        }
      }

      const outcome = await this.deliverChannel(
        envelope,
        notification,
        channel,
        rendered,
        retryCount,
      );
      if (outcome.retryStage !== undefined) {
        retryStages.push(outcome.retryStage);
      }
    }

    if (retryStages.length > 0) {
      const stage = Math.min(...retryStages);
      const delayMs = this.retryPolicy.retryDelaysMs[stage - 1];
      if (delayMs === undefined) {
        throw new DomainValidationError(
          `No retry delay configured for notification stage ${stage}.`,
          'INVALID_NOTIFICATION_RETRY_POLICY',
        );
      }
      return { retry: { stage, delayMs } };
    }

    return {};
  }

  /**
   * Compatibility wrapper for callers that want a failure to surface as an
   * exception so the transport schedules a retry.
   */
  async notify(
    envelope: Envelope<PaymentNotificationPayload>,
    options: PaymentNotificationDeliveryOptions = {},
  ): Promise<void> {
    const outcome = await this.deliver(envelope, options);
    if (outcome.retry) {
      throw new Error(
        `Notification delivery failed for message "${envelope.messageId}"; retry required.`,
      );
    }
  }

  private async deliverChannel(
    envelope: Envelope<PaymentNotificationPayload>,
    notification: NotificationRecord,
    channel: NotificationChannel,
    rendered: { readonly title: string; readonly message: string },
    retryCount: number,
  ): Promise<ChannelDeliveryOutcome> {
    const maxAttempts = this.retryPolicy.maxRetries + 1;
    const payload = envelope.payload;

    const locked = await this.repository.processLockedNotification(
      notification.id,
      async ({ notification: current }) => {
        if (current.status === 'sent' || current.status === 'undelivered') {
          return { kind: 'skip', reason: 'TERMINAL' };
        }

        const attempts = current.attempts;
        if (attempts < retryCount) {
          return { kind: 'skip', reason: 'STALE_RETRY' };
        }
        if (attempts >= retryCount + 1) {
          return { kind: 'skip', reason: 'ALREADY_PERSISTED' };
        }
        if (attempts >= maxAttempts) {
          return { kind: 'skip', reason: 'EXHAUSTED' };
        }

        const attemptNumber = attempts + 1;
        const result = await this.send(
          channel,
          current,
          rendered,
          envelope,
          attemptNumber,
        );
        const attemptedAt =
          result.status === 'sent' ? result.deliveredAt : result.failedAt;

        if (result.status === 'sent') {
          return {
            kind: 'attempt',
            status: 'sent',
            providerMessageId: result.providerMessageId,
            attemptedAt,
            nextNotificationStatus: 'sent',
            retryable: false,
          };
        }

        const retryable = result.retryable === true;
        const exhausted = retryable && attemptNumber >= maxAttempts;
        const nextNotificationStatus = !retryable || exhausted
          ? 'undelivered'
          : 'failed';
        const errorCode = sanitizeErrorCode(result.errorCode);
        const errorMessage = sanitizeErrorMessage(result.errorMessage);

        this.logger.warn('notification.delivery_failed', {
          notificationId: current.id,
          messageId: envelope.messageId,
          paymentId: payload.paymentId,
          channel,
          attemptNumber,
          errorCode,
          retryable,
        });

        return {
          kind: 'attempt',
          status: 'failed',
          errorCode,
          errorMessage,
          attemptedAt,
          nextNotificationStatus,
          retryable,
        };
      },
    );

    const decision = locked.decision;
    if (decision.kind === 'attempt') {
      if (decision.status === 'sent') {
        this.logger.info('notification.delivered', {
          notificationId: locked.notification.id,
          messageId: envelope.messageId,
          paymentId: payload.paymentId,
          channel,
          attemptNumber: locked.attempt?.attemptNumber,
          providerMessageId: decision.providerMessageId,
        });
      } else if (locked.notification.status === 'undelivered') {
        const reason = decision.retryable === true ? 'EXHAUSTED' : 'PERMANENT';
        if (reason === 'EXHAUSTED') {
          this.logger.error('notification.retry_exhausted', {
            notificationId: locked.notification.id,
            messageId: envelope.messageId,
            paymentId: payload.paymentId,
            channel,
            attempts: locked.notification.attempts,
            errorCode: decision.errorCode,
          });
        }
        this.logger.error('payment.notification.undelivered', {
          notificationId: locked.notification.id,
          messageId: envelope.messageId,
          paymentId: payload.paymentId,
          channel,
          attempts: locked.notification.attempts,
          reason,
          errorCode: decision.errorCode,
        });
      }
    } else {
      this.logSkip(envelope, locked.notification, channel, decision.reason, retryCount);
    }

    if (
      locked.notification.status === 'failed' &&
      locked.notification.attempts < maxAttempts &&
      (decision.kind === 'attempt' ||
        decision.reason === 'ALREADY_PERSISTED')
    ) {
      const stage = locked.notification.attempts;
      const delayMs = this.retryPolicy.retryDelaysMs[stage - 1];
      if (delayMs !== undefined) {
        this.logger.warn('notification.retry_scheduled', {
          notificationId: locked.notification.id,
          messageId: envelope.messageId,
          paymentId: payload.paymentId,
          channel,
          attemptNumber: locked.notification.attempts,
          retryStage: stage,
          delayMs,
        });
      }
      return { retryStage: stage };
    }

    return {};
  }

  private logSkip(
    envelope: Envelope<PaymentNotificationPayload>,
    notification: NotificationRecord,
    channel: NotificationChannel,
    reason: NotificationSkipReason,
    retryCount: number,
  ): void {
    this.logger.info('notification.duplicate_skipped', {
      notificationId: notification.id,
      messageId: envelope.messageId,
      paymentId: envelope.payload.paymentId,
      channel,
      retryHeader: retryCount,
      persistedAttempts: notification.attempts,
      status: notification.status,
      reason,
    });
  }

  private async createNotification(
    envelope: Envelope<PaymentNotificationPayload>,
    channel: NotificationChannel,
    templateCode: string,
    title: string,
    message: string,
    payload: PaymentNotificationPayload,
  ): Promise<NotificationRecord> {
    const params: Record<string, unknown> = {
      reference: payload.reference,
      total: payload.total,
    };
    if ('reason' in payload && payload.reason?.trim()) {
      params.reason = payload.reason.trim();
    }
    if ('billerReference' in payload && payload.billerReference?.trim()) {
      params.billerReference = payload.billerReference.trim();
    }

    return this.repository.create({
      recipientId: payload.customerId,
      paymentId: payload.paymentId,
      eventType: envelope.type,
      messageId: envelope.messageId,
      templateCode,
      channel,
      title,
      message,
      params,
    });
  }

  private async send(
    channel: NotificationChannel,
    notification: NotificationRecord,
    rendered: { readonly title: string; readonly message: string },
    envelope: Envelope<PaymentNotificationPayload>,
    attemptNumber: number,
  ): Promise<NotificationDeliveryResult> {
    const metadata = {
      notificationId: notification.id,
      attemptNumber,
      idempotencyKey: `${notification.id}:${attemptNumber}`,
    };

    try {
      if (channel === 'sms') {
        return await this.sms.send({
          recipientId: notification.recipientId,
          notificationId: notification.id,
          eventType: envelope.type,
          message: rendered.message,
          metadata,
        });
      }

      return await this.push.send({
        recipientId: notification.recipientId,
        notificationId: notification.id,
        eventType: envelope.type,
        title: rendered.title,
        body: rendered.message,
        metadata,
      });
    } catch {
      return {
        status: 'failed',
        channel,
        errorCode: 'NOTIFICATION_CHANNEL_EXCEPTION',
        errorMessage: 'Notification channel failed unexpectedly',
        failedAt: new Date(),
        retryable: true,
      };
    }
  }
}

function isPaymentNotificationEvent(
  type: string,
): type is NotificationEventType {
  return (
    type === 'payment.completed' ||
    type === 'payment.failed' ||
    type === 'payment.unknown'
  );
}
