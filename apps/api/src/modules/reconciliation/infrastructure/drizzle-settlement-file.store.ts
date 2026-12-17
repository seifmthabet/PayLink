import { and, desc, eq, inArray } from 'drizzle-orm';
import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRANSACTION_FACTORY } from '../../audit/index.js';
import type { AuditTransactionFactory } from '../../audit/index.js';
import { DATABASE_CONNECTION, type Database } from '../../../database/index.js';
import type {
  SettlementBillerCode,
  SettlementFileInput,
  SettlementFileReceipt,
  SettlementFileStore,
  SettlementFileWithItems,
} from '../application/settlement-file.port.js';
import type { SettlementItemInput } from '../../biller-integration/index.js';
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

  async listItemsForDate(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<readonly SettlementItemInput[]> {
    const files = await this.db
      .select({ id: settlementFiles.id })
      .from(settlementFiles)
      .where(
        and(
          eq(settlementFiles.billerCode, billerCode),
          eq(settlementFiles.businessDate, businessDate),
        ),
      )
      .orderBy(desc(settlementFiles.receivedAt))
      .limit(1);

    if (!files[0]) return [];

    const rows = await this.db
      .select({
        reference: reconciliationItems.reference,
        billerReference: reconciliationItems.billerReference,
        accountReference: reconciliationItems.accountReference,
        amount: reconciliationItems.amount,
        status: reconciliationItems.status,
        settledAt: reconciliationItems.settledAt,
      })
      .from(reconciliationItems)
      .where(eq(reconciliationItems.settlementFileId, files[0].id));

    return rows.map((row) => ({
      reference: row.reference,
      billerReference: row.billerReference,
      accountReference: row.accountReference,
      amount: row.amount,
      status: row.status as 'PAID' | 'REFUSED',
      settledAt: row.settledAt.toISOString(),
    }));
  }

  async listFilesForDate(
    businessDate: string,
  ): Promise<readonly SettlementFileWithItems[]> {
    const files = await this.db
      .select({
        id: settlementFiles.id,
        billerCode: settlementFiles.billerCode,
        businessDate: settlementFiles.businessDate,
        fileName: settlementFiles.fileName,
      })
      .from(settlementFiles)
      .where(eq(settlementFiles.businessDate, businessDate))
      .orderBy(desc(settlementFiles.receivedAt));

    if (files.length === 0) return [];

    const latestByBiller = new Map<string, (typeof files)[number]>();
    for (const file of files) {
      if (!latestByBiller.has(file.billerCode)) {
        latestByBiller.set(file.billerCode, file);
      }
    }

    const selectedFiles = [...latestByBiller.values()];
    const itemRows = await this.db
      .select({
        settlementFileId: reconciliationItems.settlementFileId,
        reference: reconciliationItems.reference,
        billerReference: reconciliationItems.billerReference,
        accountReference: reconciliationItems.accountReference,
        amount: reconciliationItems.amount,
        status: reconciliationItems.status,
        settledAt: reconciliationItems.settledAt,
      })
      .from(reconciliationItems)
      .where(
        inArray(
          reconciliationItems.settlementFileId,
          selectedFiles.map((file) => file.id),
        ),
      );

    const itemsByFileId = new Map<string, SettlementItemInput[]>();
    for (const row of itemRows) {
      const list = itemsByFileId.get(row.settlementFileId) ?? [];
      list.push({
        reference: row.reference,
        billerReference: row.billerReference,
        accountReference: row.accountReference,
        amount: row.amount,
        status: row.status as 'PAID' | 'REFUSED',
        settledAt: row.settledAt.toISOString(),
      });
      itemsByFileId.set(row.settlementFileId, list);
    }

    return selectedFiles.map((file) => ({
      id: file.id,
      billerCode: file.billerCode,
      businessDate: file.businessDate,
      fileName: file.fileName,
      items: itemsByFileId.get(file.id) ?? [],
    }));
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
}
