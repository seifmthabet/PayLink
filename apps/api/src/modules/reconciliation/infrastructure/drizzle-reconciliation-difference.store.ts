import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, sql, type SQL } from 'drizzle-orm';
import {
  AUDIT_TRANSACTION_FACTORY,
  type AuditTransactionFactory,
} from '../../audit/index.js';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  ListDifferencesQuery,
  PaginatedDifferences,
  PersistDifferenceReportInput,
  ReconciliationDifferenceRecord,
  ReconciliationDifferenceStore,
  ReviewDifferenceInput,
} from '../application/reconciliation-difference.port.js';
import type {
  ReconciliationDifferenceType,
  ReconciliationReviewStatus,
} from '../domain/reconciliation-report.js';
import type {
  PayLinkStatus,
  SettlementStatus,
} from '../domain/settlement-matcher.js';
import { reconciliationDifferences } from './reconciliation.schema.js';

@Injectable()
export class DrizzleReconciliationDifferenceStore
  implements ReconciliationDifferenceStore
{
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditTransactions: AuditTransactionFactory,
  ) {}

  async persistReportDifferences(
    input: PersistDifferenceReportInput,
  ): Promise<void> {
    const now = new Date();
    const supportFlaggedCount = input.items.filter(
      (item) => item.supportFlagged,
    ).length;
    const failedButListedCount = input.items.filter(
      (item) => item.failedButListed,
    ).length;

    await this.db.transaction(async (tx) => {
      if (input.items.length > 0) {
        await tx
          .insert(reconciliationDifferences)
          .values(
            input.items.map((item) => ({
              businessDate: input.businessDate,
              billerCode: item.billerCode,
              settlementFileId: item.settlementFileId,
              paymentReference: item.paymentReference,
              differenceType: item.differenceType,
              payLinkStatus: item.payLinkStatus,
              settlementStatus: item.settlementStatus,
              payLinkAmount: item.payLinkAmount,
              billerAmount: item.billerAmount,
              supportFlagged: item.supportFlagged,
              failedButListed: item.failedButListed,
              status: 'unreviewed',
              updatedAt: now,
            })),
          )
          .onConflictDoUpdate({
            target: [
              reconciliationDifferences.businessDate,
              reconciliationDifferences.billerCode,
              reconciliationDifferences.paymentReference,
            ],
            // Refresh detected difference metadata without clobbering support review state.
            set: {
              settlementFileId: sql`excluded.settlement_file_id`,
              differenceType: sql`excluded.difference_type`,
              payLinkStatus: sql`excluded.pay_link_status`,
              settlementStatus: sql`excluded.settlement_status`,
              payLinkAmount: sql`excluded.pay_link_amount`,
              billerAmount: sql`excluded.biller_amount`,
              supportFlagged: sql`excluded.support_flagged`,
              failedButListed: sql`excluded.failed_but_listed`,
              updatedAt: now,
            },
          });
      }

      await this.auditTransactions.forTransaction(tx).record({
        action: 'reconciliation.differences.recorded',
        entityType: 'reconciliation_report',
        entityId: input.businessDate,
        actorId: input.actorId,
        actorType: input.actorType,
        details: {
          businessDate: input.businessDate,
          differenceCount: input.items.length,
          supportFlaggedCount,
          failedButListedCount,
        },
      });
    });
  }

  async list(query: ListDifferencesQuery): Promise<PaginatedDifferences> {
    const predicates: SQL[] = [];

    if (query.status !== undefined) {
      predicates.push(eq(reconciliationDifferences.status, query.status));
    }
    if (query.businessDate !== undefined) {
      predicates.push(
        eq(reconciliationDifferences.businessDate, query.businessDate),
      );
    }
    if (query.billerCode !== undefined) {
      predicates.push(
        eq(reconciliationDifferences.billerCode, query.billerCode),
      );
    }
    if (query.differenceType !== undefined) {
      predicates.push(
        eq(reconciliationDifferences.differenceType, query.differenceType),
      );
    }

    const where = predicates.length > 0 ? and(...predicates) : undefined;
    const offset = (query.page - 1) * query.limit;

    const [totalRow] = await this.db
      .select({ total: count() })
      .from(reconciliationDifferences)
      .where(where);

    const totalItems = Number(totalRow?.total ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / query.limit));

    const rows = await this.db
      .select()
      .from(reconciliationDifferences)
      .where(where)
      .orderBy(
        desc(reconciliationDifferences.createdAt),
        desc(reconciliationDifferences.id),
      )
      .limit(query.limit)
      .offset(offset);

    return {
      data: rows.map(toRecord),
      pagination: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages,
      },
    };
  }

  async review(
    input: ReviewDifferenceInput,
  ): Promise<ReconciliationDifferenceRecord | null> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(reconciliationDifferences)
        .where(eq(reconciliationDifferences.id, input.id))
        .for('update')
        .limit(1);

      if (!existing) {
        return null;
      }

      const now = new Date();
      const [updated] = await tx
        .update(reconciliationDifferences)
        .set({
          status: input.status,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          reviewedBy: input.actorId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(reconciliationDifferences.id, input.id))
        .returning();

      if (!updated) {
        return null;
      }

      await this.auditTransactions.forTransaction(tx).record({
        action: `reconciliation.difference.${input.status}`,
        entityType: 'reconciliation_difference',
        entityId: updated.id,
        actorId: input.actorId,
        actorType: 'USER',
        reason: input.notes ?? null,
        details: {
          previousStatus: existing.status,
          nextStatus: updated.status,
          businessDate: updated.businessDate,
          billerCode: updated.billerCode,
          paymentReference: updated.paymentReference,
          differenceType: updated.differenceType,
        },
      });

      return toRecord(updated);
    });
  }
}

function toRecord(
  row: typeof reconciliationDifferences.$inferSelect,
): ReconciliationDifferenceRecord {
  return {
    id: row.id,
    businessDate: row.businessDate,
    billerCode: row.billerCode,
    settlementFileId: row.settlementFileId,
    paymentReference: row.paymentReference,
    differenceType: row.differenceType as ReconciliationDifferenceType,
    payLinkStatus: (row.payLinkStatus as PayLinkStatus | null) ?? null,
    settlementStatus:
      (row.settlementStatus as SettlementStatus | null) ?? null,
    payLinkAmount: row.payLinkAmount ?? null,
    billerAmount: row.billerAmount ?? null,
    supportFlagged: row.supportFlagged,
    failedButListed: row.failedButListed,
    status: row.status as ReconciliationReviewStatus,
    notes: row.notes ?? null,
    reviewedBy: row.reviewedBy ?? null,
    reviewedAt: row.reviewedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
