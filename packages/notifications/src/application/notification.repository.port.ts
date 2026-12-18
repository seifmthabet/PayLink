import type {
  NotificationAttemptStatus,
  NotificationChannel,
  NotificationStatus,
} from '../domain/notification.types.js';

export const NOTIFICATION_REPOSITORY = Symbol('NOTIFICATION_REPOSITORY');

export interface NotificationRecord {
  readonly id: string;
  readonly recipientId: string;
  readonly paymentId: string | null;
  readonly eventType: string;
  readonly messageId: string | null;
  readonly templateCode: string;
  readonly channel: NotificationChannel;
  readonly title: string;
  readonly message: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly status: NotificationStatus;
  readonly attempts: number;
  readonly lastAttemptAt: Date | null;
  readonly sentAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NotificationAttemptRecord {
  readonly id: string;
  readonly notificationId: string;
  readonly attemptNumber: number;
  readonly channel: NotificationChannel;
  readonly status: NotificationAttemptStatus;
  readonly providerMessageId: string | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly attemptedAt: Date;
}

export interface NotificationWithAttemptsRecord extends NotificationRecord {
  readonly attemptsList: readonly NotificationAttemptRecord[];
}

export interface CreateNotificationInput {
  readonly recipientId: string;
  readonly paymentId?: string | null;
  readonly eventType: string;
  readonly messageId?: string | null;
  readonly templateCode: string;
  readonly channel: NotificationChannel;
  readonly title: string;
  readonly message: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly status?: NotificationStatus;
}

export interface RecordNotificationAttemptInput {
  readonly notificationId: string;
  readonly attemptNumber: number;
  readonly channel: NotificationChannel;
  readonly status: NotificationAttemptStatus;
  readonly providerMessageId?: string | null;
  readonly errorCode?: string | null;
  readonly errorMessage?: string | null;
  readonly attemptedAt?: Date;
  readonly nextNotificationStatus: NotificationStatus;
}

export interface RecordedNotificationAttemptResult {
  readonly notification: NotificationRecord;
  readonly attempt: NotificationAttemptRecord;
}

export type NotificationSkipReason =
  | 'TERMINAL'
  | 'STALE_RETRY'
  | 'ALREADY_PERSISTED'
  | 'EXHAUSTED';

export type NotificationAttemptDecision =
  | {
      readonly kind: 'attempt';
      readonly status: NotificationAttemptStatus;
      readonly providerMessageId?: string | null;
      readonly errorCode?: string | null;
      readonly errorMessage?: string | null;
      readonly attemptedAt: Date;
      readonly nextNotificationStatus: NotificationStatus;
      readonly retryable?: boolean;
    }
  | {
      readonly kind: 'skip';
      readonly reason: NotificationSkipReason;
    };

export interface LockedNotificationContext {
  readonly notification: NotificationRecord;
  readonly latestAttempt: NotificationAttemptRecord | null;
}

export interface LockedNotificationResult {
  readonly notification: NotificationRecord;
  readonly attempt?: NotificationAttemptRecord;
  readonly decision: NotificationAttemptDecision;
}

export interface NotificationRecipientPage {
  readonly items: readonly NotificationRecord[];
  readonly page: number;
  readonly limit: number;
  readonly totalItems: number;
  readonly totalPages: number;
}

export interface NotificationRepository {
  create(input: CreateNotificationInput): Promise<NotificationRecord>;
  recordAttempt(
    input: RecordNotificationAttemptInput,
  ): Promise<RecordedNotificationAttemptResult>;
  /**
   * Locks the notification row (`SELECT ... FOR UPDATE`), lets the caller
   * perform the provider call while the row is locked, then atomically
   * persists the attempt and updates status/attempts.
   */
  processLockedNotification(
    notificationId: string,
    work: (context: LockedNotificationContext) => Promise<NotificationAttemptDecision>,
  ): Promise<LockedNotificationResult>;
  findById(id: string): Promise<NotificationWithAttemptsRecord | null>;
  findByPaymentId(
    paymentId: string,
  ): Promise<readonly NotificationWithAttemptsRecord[]>;
  listByRecipient(
    recipientId: string,
    page: number,
    limit: number,
  ): Promise<NotificationRecipientPage>;
}
