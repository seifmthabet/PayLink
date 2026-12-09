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

export interface NotificationRepository {
  create(input: CreateNotificationInput): Promise<NotificationRecord>;
  recordAttempt(
    input: RecordNotificationAttemptInput,
  ): Promise<RecordedNotificationAttemptResult>;
  findById(id: string): Promise<NotificationWithAttemptsRecord | null>;
  findByPaymentId(
    paymentId: string,
  ): Promise<readonly NotificationWithAttemptsRecord[]>;
}
