import { and, asc, desc, eq } from 'drizzle-orm';
import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRANSACTION_FACTORY } from '../../audit/index.js';
import type { AuditTransactionFactory } from '../../audit/index.js';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  SettlementBillerCode,
  SettlementFileInput,
  SettlementFileReceipt,
  SettlementItemInput,
  SettlementReportFile,
  SettlementFileStore,
} from '../application/settlement-file.port.js';
import {
  reconciliationItems,
  settlementFiles,
} from './reconciliation.schema.js';

@Injectable()
export class DrizzleSettlementFileStore implements SettlementFileStore {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditTransactions: AuditTransactionFactory,
  ) {}

  async hasFileForDate(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<boolean> {
    const [file] = await this.db
      .select({ id: settlementFiles.id })
      .from(settlementFiles)
      .where(
        and(
          eq(settlementFiles.billerCode, billerCode),
          eq(settlementFiles.businessDate, businessDate),
        ),
      )
      .limit(1);
    return file !== undefined;
  }

  async ingest(input: SettlementFileInput): Promise<SettlementFileReceipt> {
    return this.db.transaction(async (tx) => {
      const [file] = await tx
        .insert(settlementFiles)
        .values({
          billerCode: input.billerCode,
          businessDate: input.businessDate,
          fileName: input.fileName,
          sha256: input.sha256,
          content: input.content,
          itemCount: input.items.length,
        })
        .onConflictDoNothing()
        .returning({
          id: settlementFiles.id,
          itemCount: settlementFiles.itemCount,
        });

      if (!file) {
        const [existing] = await tx
          .select({
            id: settlementFiles.id,
            itemCount: settlementFiles.itemCount,
          })
          .from(settlementFiles)
          .where(
            and(
              eq(settlementFiles.billerCode, input.billerCode),
              eq(settlementFiles.businessDate, input.businessDate),
              eq(settlementFiles.sha256, input.sha256),
            ),
          )
          .limit(1);
        if (!existing) {
          throw new Error(
            'Settlement file insert conflicted without a matching file',
          );
        }
        return { ...existing, duplicate: true };
      }

      if (input.items.length > 0) {
        await tx.insert(reconciliationItems).values(
          input.items.map((item) => ({
            settlementFileId: file.id,
            reference: item.reference,
            billerReference: item.billerReference,
            accountReference: item.accountReference,
            amount: item.amount,
            status: item.status,
            settledAt: new Date(item.settledAt),
          })),
        );
      }

      await this.auditTransactions.forTransaction(tx).record({
        action: 'reconciliation.settlement_file.ingested',
        entityType: 'settlement_file',
        entityId: file.id,
        actorId: 'system:settlement-ingestion',
        actorType: 'SYSTEM',
        details: {
          billerCode: input.billerCode,
          businessDate: input.businessDate,
          itemCount: input.items.length,
          sha256: input.sha256,
        },
      });

      return { ...file, duplicate: false };
    });
  }

  async listReportsForDate(
    businessDate: string,
  ): Promise<SettlementReportFile[]> {
    const rows = await this.db
      .select({
        fileId: settlementFiles.id,
        billerCode: settlementFiles.billerCode,
        businessDate: settlementFiles.businessDate,
        fileName: settlementFiles.fileName,
        reference: reconciliationItems.reference,
        billerReference: reconciliationItems.billerReference,
        accountReference: reconciliationItems.accountReference,
        amount: reconciliationItems.amount,
        status: reconciliationItems.status,
        settledAt: reconciliationItems.settledAt,
      })
      .from(settlementFiles)
      .leftJoin(
        reconciliationItems,
        eq(reconciliationItems.settlementFileId, settlementFiles.id),
      )
      .where(eq(settlementFiles.businessDate, businessDate))
      .orderBy(
        asc(settlementFiles.billerCode),
        desc(settlementFiles.receivedAt),
        asc(reconciliationItems.reference),
      );

    const filesByIdentity = new Map<
      string,
      {
        readonly report: Omit<SettlementReportFile, 'items'>;
        readonly items: SettlementItemInput[];
      }
    >();
    for (const row of rows) {
      let file = filesByIdentity.get(row.fileId);
      if (file === undefined) {
        file = {
          report: {
            billerCode: row.billerCode as SettlementBillerCode,
            businessDate: row.businessDate,
            fileName: row.fileName,
          },
          items: [],
        };
        filesByIdentity.set(row.fileId, file);
      }
      if (row.reference !== null) {
        file.items.push({
          reference: row.reference,
          billerReference: row.billerReference,
          accountReference: row.accountReference!,
          amount: row.amount!,
          status: row.status as SettlementItemInput['status'],
          settledAt: row.settledAt!.toISOString(),
        });
      }
    }

    return [...filesByIdentity.values()].map(({ report, items }) => ({
      ...report,
      items,
    }));
  }
}
