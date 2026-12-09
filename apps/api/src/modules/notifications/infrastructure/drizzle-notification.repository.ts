import { Inject, Injectable } from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  CreateNotificationInput,
  NotificationAttemptRecord,
  NotificationRecord,
  NotificationRepository,
  NotificationWithAttemptsRecord,
  RecordNotificationAttemptInput,
  RecordedNotificationAttemptResult,
} from '../application/notification.repository.port.js';
import type {
  NotificationAttemptStatus,
  NotificationChannel,
  NotificationStatus,
} from '../domain/notification.types.js';
import {
  notificationAttempts,
  notifications,
  type NotificationAttemptRow,
  type NotificationRow,
} from './notifications.schema.js';

function postgresErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  while (current && typeof current === 'object') {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function mapPersistenceError(error: unknown): never {
  const code = postgresErrorCode(error);
  if (code === '23505') {
    throw new ConflictDomainError(
      'Notification or attempt already exists.',
      'NOTIFICATION_CONFLICT',
    );
  }
  if (code === '23503' || code === '23514') {
    throw new DomainValidationError(
      'Invalid notification persistence payload.',
      'NOTIFICATION_CONSTRAINT_VIOLATION',
    );
  }
  throw error;
}

function toNotificationRecord(row: NotificationRow): NotificationRecord {
  return {
    id: row.id,
    recipientId: row.recipientId,
    paymentId: row.paymentId,
    eventType: row.eventType,
    messageId: row.messageId,
    templateCode: row.templateCode,
    channel: row.channel as NotificationChannel,
    title: row.title,
    message: row.message,
    params: row.params,
    status: row.status as NotificationStatus,
    attempts: row.attempts,
    lastAttemptAt: row.lastAttemptAt,
    sentAt: row.sentAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toAttemptRecord(
  row: NotificationAttemptRow,
): NotificationAttemptRecord {
  return {
    id: row.id,
    notificationId: row.notificationId,
    attemptNumber: row.attemptNumber,
    channel: row.channel as NotificationChannel,
    status: row.status as NotificationAttemptStatus,
    providerMessageId: row.providerMessageId,
    errorCode: row.errorCode,
    errorMessage: row.errorMessage,
    attemptedAt: row.attemptedAt,
  };
}

@Injectable()
export class DrizzleNotificationRepository implements NotificationRepository {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
  ) {}

  async create(input: CreateNotificationInput): Promise<NotificationRecord> {
    try {
      const [row] = await this.db
        .insert(notifications)
        .values({
          recipientId: input.recipientId,
          paymentId: input.paymentId ?? null,
          eventType: input.eventType,
          messageId: input.messageId ?? null,
          templateCode: input.templateCode,
          channel: input.channel,
          title: input.title,
          message: input.message,
          params: input.params ? { ...input.params } : {},
          status: input.status ?? 'pending',
        })
        .returning();

      return toNotificationRecord(row);
    } catch (error) {
      mapPersistenceError(error);
    }
  }

  async recordAttempt(
    input: RecordNotificationAttemptInput,
  ): Promise<RecordedNotificationAttemptResult> {
    const attemptedAt = input.attemptedAt ?? new Date();

    try {
      return await this.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(notifications)
          .where(eq(notifications.id, input.notificationId))
          .for('update');

        if (!existing) {
          throw new EntityNotFoundError(
            `Notification "${input.notificationId}" not found.`,
            'NOTIFICATION_NOT_FOUND',
          );
        }

        const [attemptRow] = await tx
          .insert(notificationAttempts)
          .values({
            notificationId: input.notificationId,
            attemptNumber: input.attemptNumber,
            channel: input.channel,
            status: input.status,
            providerMessageId: input.providerMessageId ?? null,
            errorCode: input.errorCode ?? null,
            errorMessage: input.errorMessage ?? null,
            attemptedAt,
          })
          .returning();

        const [updatedNotification] = await tx
          .update(notifications)
          .set({
            status: input.nextNotificationStatus,
            attempts: existing.attempts + 1,
            lastAttemptAt: attemptedAt,
            sentAt: input.status === 'sent' ? attemptedAt : existing.sentAt,
            updatedAt: attemptedAt,
          })
          .where(eq(notifications.id, input.notificationId))
          .returning();

        return {
          notification: toNotificationRecord(updatedNotification),
          attempt: toAttemptRecord(attemptRow),
        };
      });
    } catch (error) {
      if (error instanceof EntityNotFoundError) {
        throw error;
      }
      mapPersistenceError(error);
    }
  }

  async findById(
    id: string,
  ): Promise<NotificationWithAttemptsRecord | null> {
    const [row] = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.id, id));

    if (!row) {
      return null;
    }

    const attemptRows = await this.db
      .select()
      .from(notificationAttempts)
      .where(eq(notificationAttempts.notificationId, id))
      .orderBy(asc(notificationAttempts.attemptNumber));

    return {
      ...toNotificationRecord(row),
      attemptsList: attemptRows.map(toAttemptRecord),
    };
  }

  async findByPaymentId(
    paymentId: string,
  ): Promise<readonly NotificationWithAttemptsRecord[]> {
    const rows = await this.db
      .select()
      .from(notifications)
      .where(eq(notifications.paymentId, paymentId))
      .orderBy(asc(notifications.createdAt));

    if (rows.length === 0) {
      return [];
    }

    const notificationIds = rows.map((row) => row.id);
    const attemptRows = await this.db
      .select()
      .from(notificationAttempts)
      .where(inArray(notificationAttempts.notificationId, notificationIds))
      .orderBy(asc(notificationAttempts.attemptNumber));

    const attemptsByNotificationId = new Map<
      string,
      NotificationAttemptRecord[]
    >();
    for (const attemptRow of attemptRows) {
      const list = attemptsByNotificationId.get(attemptRow.notificationId);
      const record = toAttemptRecord(attemptRow);
      if (list) {
        list.push(record);
      } else {
        attemptsByNotificationId.set(attemptRow.notificationId, [record]);
      }
    }

    return rows.map((row) => ({
      ...toNotificationRecord(row),
      attemptsList: attemptsByNotificationId.get(row.id) ?? [],
    }));
  }
}
