import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { ConflictDomainError } from '../../../../common/errors/domain.error.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../../database/index.js';
import {
  type NetCoBatchPoll,
  type NetCoBatchResultRow,
  type NetCoBatchStore,
  type NetCoBatchSubmission,
  type NetCoPaymentRecord,
  type NetCoPendingOutcome,
  type NetCoQueueInput,
  NetCoResultMismatchError,
} from '../../application/netco-batch.port.js';
import { netcoBatchItems, netcoBatches } from './netco-batch.schema.js';
import { toNetCoBatchCsv } from './netco-csv.js';

interface BatchLeaseRow {
  id: string;
  business_date: string;
  file_name: string;
  content: string;
  attempts: number;
}

interface BatchPollLeaseRow {
  id: string;
  business_date: string;
  batch_reference: string;
  attempts: number;
}

@Injectable()
export class DrizzleNetCoBatchStore implements NetCoBatchStore {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async enqueue(input: NetCoQueueInput): Promise<void> {
    const requestHash = createHash('sha256')
      .update(`${input.reference}\0${input.account}\0${input.amount}`)
      .digest('hex');

    await this.db
      .insert(netcoBatchItems)
      .values({
        reference: input.reference,
        account: input.account,
        amount: input.amount,
        businessDate: input.businessDate,
        requestHash,
      })
      .onConflictDoNothing({ target: netcoBatchItems.reference });

    const [existing] = await this.db
      .select({
        requestHash: netcoBatchItems.requestHash,
      })
      .from(netcoBatchItems)
      .where(eq(netcoBatchItems.reference, input.reference))
      .limit(1);

    if (!existing) {
      throw new Error(
        `NetCo queue insert was not visible for ${input.reference}`,
      );
    }
    if (existing.requestHash !== requestHash) {
      throw new ConflictDomainError(
        'The NetCo payment reference was already used with different details.',
        'NETCO_REFERENCE_CONFLICT',
      );
    }
  }

  async findPayment(reference: string): Promise<NetCoPaymentRecord | null> {
    const [row] = await this.db
      .select()
      .from(netcoBatchItems)
      .where(eq(netcoBatchItems.reference, reference))
      .limit(1);
    if (!row) return null;

    return {
      reference: row.reference,
      account: row.account,
      amount: row.amount,
      businessDate: row.businessDate,
      state: readPaymentState(row.state),
      batchReference: await this.findBatchReference(row.batchId),
      billerReference: row.billerReference,
      errorCode: row.errorCode,
    };
  }

  async claimBatch(
    eligibleThrough: string,
    now: Date,
    leaseMs: number,
  ): Promise<NetCoBatchSubmission | null> {
    const retry = await this.db.execute<BatchLeaseRow>(sql`
      UPDATE "biller_integration"."netco_batches" AS batch
      SET status = 'UPLOADING',
          attempts = batch.attempts + 1,
          next_action_at = ${now}::timestamptz + (${leaseMs}::bigint * interval '1 millisecond'),
          updated_at = ${now}::timestamptz
      WHERE batch.id = (
        SELECT candidate.id
        FROM "biller_integration"."netco_batches" AS candidate
        WHERE candidate.business_date <= ${eligibleThrough}
          AND candidate.status IN ('RETRYABLE', 'UPLOADING')
          AND candidate.next_action_at <= ${now}::timestamptz
        ORDER BY candidate.business_date, candidate.created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING batch.id, batch.business_date, batch.file_name, batch.content, batch.attempts
    `);
    if (retry.rows[0]) return toSubmission(retry.rows[0]);

    return this.db.transaction(async (tx) => {
      const [candidate] = await tx
        .select({ businessDate: netcoBatchItems.businessDate })
        .from(netcoBatchItems)
        .where(
          and(
            eq(netcoBatchItems.state, 'QUEUED'),
            isNull(netcoBatchItems.batchId),
            lte(netcoBatchItems.businessDate, eligibleThrough),
          ),
        )
        .orderBy(netcoBatchItems.businessDate)
        .limit(1);

      if (!candidate) return null;

      await tx.execute(sql`
        SELECT pg_advisory_xact_lock(hashtext(${'netco:' + candidate.businessDate}))
      `);

      const [existingBatch] = await tx
        .select({ id: netcoBatches.id })
        .from(netcoBatches)
        .where(eq(netcoBatches.businessDate, candidate.businessDate))
        .limit(1);
      if (existingBatch) return null;

      const items = await tx
        .select({
          reference: netcoBatchItems.reference,
          account: netcoBatchItems.account,
          amount: netcoBatchItems.amount,
        })
        .from(netcoBatchItems)
        .where(
          and(
            eq(netcoBatchItems.businessDate, candidate.businessDate),
            eq(netcoBatchItems.state, 'QUEUED'),
            isNull(netcoBatchItems.batchId),
          ),
        )
        .orderBy(netcoBatchItems.reference)
        .for('update');

      if (items.length === 0) return null;

      const fileName = `netco-${candidate.businessDate}.csv`;
      const content = toNetCoBatchCsv(items);
      const [batch] = await tx
        .insert(netcoBatches)
        .values({
          businessDate: candidate.businessDate,
          fileName,
          content,
          status: 'UPLOADING',
          attempts: 1,
          nextActionAt: new Date(now.getTime() + leaseMs),
          updatedAt: now,
        })
        .returning({
          id: netcoBatches.id,
          businessDate: netcoBatches.businessDate,
          fileName: netcoBatches.fileName,
          content: netcoBatches.content,
          attempts: netcoBatches.attempts,
        });

      if (!batch) throw new Error('NetCo batch insert returned no row');

      await tx
        .update(netcoBatchItems)
        .set({
          batchId: batch.id,
          state: 'PROCESSING',
          updatedAt: now,
        })
        .where(
          inArray(
            netcoBatchItems.reference,
            items.map((item) => item.reference),
          ),
        );

      return toSubmission({
        id: batch.id,
        business_date: batch.businessDate,
        file_name: batch.fileName,
        content: batch.content,
        attempts: batch.attempts,
      });
    });
  }

  async claimDueBatch(
    now: Date,
    leaseMs: number,
  ): Promise<NetCoBatchPoll | null> {
    const result = await this.db.execute<BatchPollLeaseRow>(sql`
      UPDATE "biller_integration"."netco_batches" AS batch
      SET next_action_at = ${now}::timestamptz + (${leaseMs}::bigint * interval '1 millisecond'),
          updated_at = ${now}::timestamptz
      WHERE batch.id = (
        SELECT candidate.id
        FROM "biller_integration"."netco_batches" AS candidate
        WHERE candidate.status = 'PROCESSING'
          AND candidate.batch_reference IS NOT NULL
          AND candidate.next_action_at <= ${now}::timestamptz
        ORDER BY candidate.next_action_at, candidate.created_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING batch.id, batch.business_date, batch.batch_reference, batch.attempts
    `);
    const row = result.rows[0];
    return row
      ? {
          id: row.id,
          businessDate: row.business_date,
          batchReference: row.batch_reference,
          attempt: row.attempts,
        }
      : null;
  }

  async markBatchSubmitted(
    id: string,
    batchReference: string,
    nextPollAt: Date,
  ): Promise<void> {
    await this.db
      .update(netcoBatches)
      .set({
        status: 'PROCESSING',
        batchReference,
        nextActionAt: nextPollAt,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(eq(netcoBatches.id, id));
  }

  async retryBatch(id: string, error: string, retryAt: Date): Promise<void> {
    await this.db
      .update(netcoBatches)
      .set({
        status: 'RETRYABLE',
        nextActionAt: retryAt,
        lastError: error.slice(0, 2000),
        updatedAt: new Date(),
      })
      .where(eq(netcoBatches.id, id));
  }

  async rejectBatch(
    id: string,
    errorCode: string,
    message: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(netcoBatches)
        .set({
          status: 'REJECTED',
          lastError: message.slice(0, 2000),
          updatedAt: new Date(),
        })
        .where(eq(netcoBatches.id, id));
      await tx
        .update(netcoBatchItems)
        .set({
          state: 'REFUSED',
          errorCode,
          updatedAt: new Date(),
        })
        .where(eq(netcoBatchItems.batchId, id));
    });
  }

  async rescheduleBatchPoll(id: string, nextPollAt: Date): Promise<void> {
    await this.db
      .update(netcoBatches)
      .set({ nextActionAt: nextPollAt, updatedAt: new Date() })
      .where(eq(netcoBatches.id, id));
  }

  async completeBatch(
    id: string,
    rows: readonly NetCoBatchResultRow[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const expected = await tx
        .select({ reference: netcoBatchItems.reference })
        .from(netcoBatchItems)
        .where(eq(netcoBatchItems.batchId, id));
      const expectedReferences = new Set(
        expected.map((item) => item.reference),
      );
      if (
        rows.length !== expected.length ||
        rows.some((row) => !expectedReferences.delete(row.reference)) ||
        expectedReferences.size !== 0
      ) {
        throw new NetCoResultMismatchError();
      }

      for (const row of rows) {
        await tx
          .update(netcoBatchItems)
          .set({
            state: row.status,
            errorCode: row.errorCode || null,
            billerReference: row.billerReference || null,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(netcoBatchItems.reference, row.reference),
              eq(netcoBatchItems.batchId, id),
            ),
          );
      }
      await tx
        .update(netcoBatches)
        .set({ status: 'COMPLETED', lastError: null, updatedAt: new Date() })
        .where(eq(netcoBatches.id, id));
    });
  }

  async markBatchResultInvalid(id: string, message: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(netcoBatches)
        .set({
          status: 'RESULT_INVALID',
          lastError: message.slice(0, 2000),
          updatedAt: new Date(),
        })
        .where(eq(netcoBatches.id, id));
      await tx
        .update(netcoBatchItems)
        .set({ state: 'RESULT_INVALID', updatedAt: new Date() })
        .where(eq(netcoBatchItems.batchId, id));
    });
  }

  async listPendingOutcomes(
    limit: number,
  ): Promise<readonly NetCoPendingOutcome[]> {
    const rows = await this.db
      .select({
        reference: netcoBatchItems.reference,
        amount: netcoBatchItems.amount,
        account: netcoBatchItems.account,
        businessDate: netcoBatchItems.businessDate,
        status: netcoBatchItems.state,
        errorCode: netcoBatchItems.errorCode,
        billerReference: netcoBatchItems.billerReference,
      })
      .from(netcoBatchItems)
      .innerJoin(netcoBatches, eq(netcoBatchItems.batchId, netcoBatches.id))
      .where(
        and(
          inArray(netcoBatchItems.state, ['PAID', 'REFUSED']),
          isNull(netcoBatchItems.outcomeAppliedAt),
          inArray(netcoBatches.status, ['COMPLETED', 'REJECTED']),
        ),
      )
      .orderBy(netcoBatchItems.createdAt)
      .limit(limit);

    return rows.map((row) => ({
      reference: row.reference,
      amount: row.amount,
      account: row.account,
      businessDate: row.businessDate,
      status: row.status as 'PAID' | 'REFUSED',
      errorCode: row.errorCode ?? '',
      billerReference: row.billerReference ?? '',
    }));
  }

  async markOutcomeApplied(reference: string): Promise<void> {
    await this.db
      .update(netcoBatchItems)
      .set({ outcomeAppliedAt: new Date(), updatedAt: new Date() })
      .where(eq(netcoBatchItems.reference, reference));
  }

  private async findBatchReference(
    batchId: string | null,
  ): Promise<string | null> {
    if (!batchId) return null;
    const [batch] = await this.db
      .select({ batchReference: netcoBatches.batchReference })
      .from(netcoBatches)
      .where(eq(netcoBatches.id, batchId))
      .limit(1);
    return batch?.batchReference ?? null;
  }
}

function toSubmission(row: BatchLeaseRow): NetCoBatchSubmission {
  return {
    id: row.id,
    businessDate: row.business_date,
    fileName: row.file_name,
    content: row.content,
    attempt: row.attempts,
  };
}

function readPaymentState(state: string): NetCoPaymentRecord['state'] {
  if (
    state === 'QUEUED' ||
    state === 'PROCESSING' ||
    state === 'PAID' ||
    state === 'REFUSED' ||
    state === 'RESULT_INVALID'
  ) {
    return state;
  }
  throw new Error(`Unexpected persisted NetCo payment state "${state}"`);
}
