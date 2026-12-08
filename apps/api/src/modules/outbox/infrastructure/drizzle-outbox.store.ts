import { Inject, Injectable } from '@nestjs/common';
import type { Envelope } from '@repo/contracts';
import { asc, eq, sql } from 'drizzle-orm';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import {
  DATABASE_CONNECTION,
  type Database,
  type DatabaseExecutor,
} from '../../../database/index.js';
import type {
  OutboxPaymentEventReadPort,
  OutboxRecord,
  OutboxRelayStore,
  OutboxTransaction,
  OutboxWriter,
  PaymentEventPublicationView,
} from '../application/outbox.port.js';
import { outboxMessages } from './outbox.schema.js';

interface ClaimedOutboxRow {
  id: string;
  message_id: string;
  type: string;
  version: number;
  occurred_at: Date | string;
  payload: unknown;
  attempts: number;
}

const MAX_ERROR_LENGTH = 2000;

function isDatabaseExecutor(value: unknown): value is DatabaseExecutor {
  return (
    typeof value === 'object' &&
    value !== null &&
    'insert' in value &&
    typeof (value as { insert: unknown }).insert === 'function'
  );
}

@Injectable()
export class DrizzleOutboxStore
  implements OutboxWriter, OutboxRelayStore, OutboxPaymentEventReadPort
{
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async enqueue<T>(
    envelope: Envelope<T>,
    tx: OutboxTransaction,
  ): Promise<void> {
    if (!isDatabaseExecutor(tx)) {
      throw new DomainValidationError(
        'Outbox enqueue requires an active database transaction executor',
        'INVALID_OUTBOX_TRANSACTION',
      );
    }

    const occurredAt = new Date(envelope.occurredAt);
    if (Number.isNaN(occurredAt.getTime())) {
      throw new DomainValidationError(
        'Invalid outbox envelope occurredAt timestamp',
        'INVALID_OUTBOX_ENVELOPE',
      );
    }

    await tx
      .insert(outboxMessages)
      .values({
        messageId: envelope.messageId,
        type: envelope.type,
        version: envelope.version,
        occurredAt,
        payload: envelope.payload,
      })
      .onConflictDoNothing({ target: outboxMessages.messageId });
  }

  async claimBatch(
    limit: number,
    leaseMs: number,
  ): Promise<readonly OutboxRecord[]> {
    const safeLimit = Math.trunc(limit);
    const safeLeaseMs = Math.trunc(leaseMs);
    if (safeLimit <= 0 || safeLeaseMs <= 0) {
      return [];
    }

    const result = await this.db.execute<ClaimedOutboxRow>(sql`
      UPDATE "messaging"."outbox_messages" AS message
      SET available_at = now() + (${safeLeaseMs}::bigint * interval '1 millisecond'),
          attempts = message.attempts + 1
      WHERE message.id IN (
        SELECT candidate.id
        FROM "messaging"."outbox_messages" AS candidate
        WHERE candidate.published_at IS NULL
          AND candidate.available_at <= now()
        ORDER BY candidate.occurred_at, candidate.id
        LIMIT ${safeLimit}::int
        FOR UPDATE SKIP LOCKED
      )
      RETURNING message.id,
                message.message_id,
                message.type,
                message.version,
                message.occurred_at,
                message.payload,
                message.attempts
    `);

    return result.rows.map((row) => ({
      id: row.id,
      attempts: row.attempts,
      envelope: {
        messageId: row.message_id,
        type: row.type,
        version: row.version,
        occurredAt: new Date(row.occurred_at).toISOString(),
        payload: row.payload,
      },
    }));
  }

  async listForPayment(
    paymentId: string,
  ): Promise<readonly PaymentEventPublicationView[]> {
    const rows = await this.db
      .select({
        id: outboxMessages.id,
        eventType: outboxMessages.type,
        attempts: outboxMessages.attempts,
        createdAt: outboxMessages.createdAt,
        publishedAt: outboxMessages.publishedAt,
        lastError: outboxMessages.lastError,
      })
      .from(outboxMessages)
      .where(sql`${outboxMessages.payload} ->> 'paymentId' = ${paymentId}`)
      .orderBy(asc(outboxMessages.createdAt), asc(outboxMessages.id));

    return rows.map(
      (row): PaymentEventPublicationView => ({
        id: row.id,
        eventType: row.eventType,
        status: row.publishedAt === null ? 'pending' : 'published',
        attempts: row.attempts,
        createdAt: row.createdAt,
        publishedAt: row.publishedAt,
        lastPublishError: row.lastError,
      }),
    );
  }

  async markPublished(id: string): Promise<void> {
    await this.db
      .update(outboxMessages)
      .set({ publishedAt: new Date() })
      .where(eq(outboxMessages.id, id));
  }

  async markFailed(id: string, error: string, retryAt: Date): Promise<void> {
    await this.db
      .update(outboxMessages)
      .set({
        availableAt: retryAt,
        lastError: error.slice(0, MAX_ERROR_LENGTH),
      })
      .where(eq(outboxMessages.id, id));
  }
}
