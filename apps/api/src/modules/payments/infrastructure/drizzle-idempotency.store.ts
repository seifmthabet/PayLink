import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lte, or } from 'drizzle-orm';

import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  ClaimInput,
  ClaimResult,
  CompleteInput,
  IdempotencyRecord,
  IdempotencyStore,
  ReclaimInput,
  ReleaseInput,
} from '../application/idempotency-store.port.js';
import {
  idempotencyKeys,
  type IdempotencyKeyRow,
} from './idempotency-key.schema.js';

@Injectable()
export class DrizzleIdempotencyStore implements IdempotencyStore {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async claim(input: ClaimInput): Promise<ClaimResult> {
    // Retry once in the unlikely event the conflicting row is deleted between
    // the insert and the follow-up select.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const inserted = await this.db
        .insert(idempotencyKeys)
        .values({
          id: randomUUID(),
          userId: input.userId,
          key: input.key,
          requestHash: input.requestHash,
          state: 'IN_PROGRESS',
          lockedUntil: input.lockedUntil,
          expiresAt: input.expiresAt,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoNothing({
          target: [idempotencyKeys.userId, idempotencyKeys.key],
        })
        .returning({ id: idempotencyKeys.id });

      if (inserted.length > 0) {
        return { acquired: true };
      }

      const record = await this.find(input.userId, input.key);
      if (record) {
        return { acquired: false, record };
      }
    }

    throw new Error(
      `Unable to claim idempotency key "${input.key}" for user "${input.userId}".`,
    );
  }

  async find(userId: string, key: string): Promise<IdempotencyRecord | null> {
    const [row] = await this.db
      .select()
      .from(idempotencyKeys)
      .where(
        and(eq(idempotencyKeys.userId, userId), eq(idempotencyKeys.key, key)),
      )
      .limit(1);

    return row ? this.toRecord(row) : null;
  }

  async complete(input: CompleteInput): Promise<boolean> {
    const updated = await this.db
      .update(idempotencyKeys)
      .set({
        state: 'COMPLETED',
        responseStatus: input.response.status,
        responseBody: input.response.body,
        lockedUntil: null,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(idempotencyKeys.userId, input.userId),
          eq(idempotencyKeys.key, input.key),
          eq(idempotencyKeys.requestHash, input.requestHash),
          eq(idempotencyKeys.state, 'IN_PROGRESS'),
        ),
      )
      .returning({ id: idempotencyKeys.id });

    return updated.length > 0;
  }

  async release(input: ReleaseInput): Promise<void> {
    await this.db
      .delete(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.userId, input.userId),
          eq(idempotencyKeys.key, input.key),
          eq(idempotencyKeys.requestHash, input.requestHash),
          eq(idempotencyKeys.state, 'IN_PROGRESS'),
        ),
      );
  }

  async reclaim(input: ReclaimInput): Promise<boolean> {
    const updated = await this.db
      .update(idempotencyKeys)
      .set({
        lockedUntil: input.lockedUntil,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(idempotencyKeys.userId, input.userId),
          eq(idempotencyKeys.key, input.key),
          eq(idempotencyKeys.requestHash, input.requestHash),
          eq(idempotencyKeys.state, 'IN_PROGRESS'),
          isNull(idempotencyKeys.responseStatus),
          isNull(idempotencyKeys.responseBody),
          or(
            isNull(idempotencyKeys.lockedUntil),
            lte(idempotencyKeys.lockedUntil, input.now),
          ),
        ),
      )
      .returning({ id: idempotencyKeys.id });

    return updated.length > 0;
  }

  async deleteExpired(now: Date): Promise<number> {
    const deleted = await this.db
      .delete(idempotencyKeys)
      .where(lte(idempotencyKeys.expiresAt, now))
      .returning({ id: idempotencyKeys.id });

    return deleted.length;
  }

  private toRecord(row: IdempotencyKeyRow): IdempotencyRecord {
    return {
      userId: row.userId,
      key: row.key,
      requestHash: row.requestHash,
      state: row.state,
      response:
        row.responseStatus === null
          ? null
          : { status: row.responseStatus, body: row.responseBody },
      lockedUntil: row.lockedUntil,
      expiresAt: row.expiresAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
