import { describe, expect, it, vi } from 'vitest';
import { Role } from '../../../common/auth/roles.enum.js';
import type { ReconciliationReportService } from '../application/reconciliation-report.service.js';
import {
  businessDateSchema,
  listReconciliationItemsQuerySchema,
  normalizeQueryDifferenceType,
  updateReconciliationItemSchema,
} from './reconciliation-report.schemas.js';
import { SupportReconciliationController } from './support-reconciliation.controller.js';

describe('SupportReconciliationController', () => {
  const supportUser = { id: 'support-1', role: Role.Support };

  it('declares @Roles(Role.Support) authorization metadata', () => {
    const metadataKeys = Reflect.getMetadataKeys(
      SupportReconciliationController,
    );
    expect(metadataKeys.length).toBeGreaterThan(0);
    const hasSupportRole = metadataKeys.some((key) => {
      const value = Reflect.getMetadata(key, SupportReconciliationController);
      return JSON.stringify(value).includes(Role.Support);
    });
    expect(hasSupportRole).toBe(true);
  });

  it('returns the read-only difference report for a business date', async () => {
    const report = {
      businessDate: '2026-12-16',
      missingSettlementFiles: [],
      summary: {
        totalCompared: 1,
        matched: 1,
        differences: 0,
        statusMismatch: 0,
        amountMismatch: 0,
        missingAtBiller: 0,
        missingInPayLink: 0,
        supportFlagged: 0,
        failedButListed: 0,
      },
      billers: [],
    };
    const generateReport = vi.fn().mockResolvedValue(report);
    const controller = new SupportReconciliationController({
      generateReport,
    } as unknown as ReconciliationReportService);

    await expect(
      controller.getReport('2026-12-16', supportUser),
    ).resolves.toEqual(report);
    expect(generateReport).toHaveBeenCalledWith('2026-12-16');
  });

  it('lists and maps reconciliation difference items with filters', async () => {
    const createdAt = new Date('2026-12-17T08:00:00.000Z');
    const listDifferences = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'diff-1',
          businessDate: '2026-12-16',
          billerCode: 'BILLER_A',
          settlementFileId: 'file-1',
          paymentReference: 'PL-HC7',
          differenceType: 'STATUS_MISMATCH',
          payLinkStatus: 'FAILED',
          settlementStatus: 'PAID',
          payLinkAmount: '250.00',
          billerAmount: '250.00',
          supportFlagged: true,
          failedButListed: true,
          status: 'unreviewed',
          notes: null,
          reviewedBy: null,
          reviewedAt: null,
          createdAt,
          updatedAt: createdAt,
        },
      ],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
    });
    const controller = new SupportReconciliationController({
      listDifferences,
    } as unknown as ReconciliationReportService);

    const parsedQuery = listReconciliationItemsQuerySchema.parse({
      status: 'unreviewed',
      differenceType: 'status_mismatch',
    });

    const response = await controller.listItems(parsedQuery, supportUser);

    expect(listDifferences).toHaveBeenCalledWith({
      page: 1,
      limit: 20,
      status: 'unreviewed',
      businessDate: undefined,
      billerCode: undefined,
      differenceType: 'STATUS_MISMATCH',
    });
    expect(response).toEqual({
      data: [
        {
          id: 'diff-1',
          businessDate: '2026-12-16',
          paymentReference: 'PL-HC7',
          billerCode: 'BILLER_A',
          differenceType: 'status_mismatch',
          payLinkStatus: 'FAILED',
          settlementStatus: 'PAID',
          payLinkAmount: '250.00',
          billerAmount: '250.00',
          supportFlagged: true,
          failedButListed: true,
          status: 'unreviewed',
          notes: null,
          reviewedBy: null,
          reviewedAt: null,
          createdAt: createdAt.toISOString(),
        },
      ],
      pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
    });
  });

  it('updates a difference item review status using the authenticated support actor', async () => {
    const createdAt = new Date('2026-12-17T08:00:00.000Z');
    const reviewedAt = new Date('2026-12-17T10:00:00.000Z');
    const reviewDifference = vi.fn().mockResolvedValue({
      id: '11111111-1111-4111-8111-111111111111',
      businessDate: '2026-12-16',
      billerCode: 'BILLER_A',
      settlementFileId: null,
      paymentReference: 'PL-404',
      differenceType: 'MISSING_AT_BILLER',
      payLinkStatus: 'COMPLETED',
      settlementStatus: null,
      payLinkAmount: '100.00',
      billerAmount: null,
      supportFlagged: false,
      failedButListed: false,
      status: 'resolved',
      notes: 'Confirmed manual adjustment',
      reviewedBy: supportUser.id,
      reviewedAt,
      createdAt,
      updatedAt: reviewedAt,
    });
    const controller = new SupportReconciliationController({
      reviewDifference,
    } as unknown as ReconciliationReportService);

    const body = updateReconciliationItemSchema.parse({
      status: 'resolved',
      notes: 'Confirmed manual adjustment',
    });

    const result = await controller.updateItem(
      '11111111-1111-4111-8111-111111111111',
      body,
      supportUser,
    );

    expect(reviewDifference).toHaveBeenCalledWith({
      id: '11111111-1111-4111-8111-111111111111',
      status: 'resolved',
      notes: 'Confirmed manual adjustment',
      actorId: 'support-1',
    });
    expect(result).toMatchObject({
      differenceType: 'missing_in_biller',
      status: 'resolved',
      reviewedBy: 'support-1',
      reviewedAt: reviewedAt.toISOString(),
    });
  });

  it('validates calendar dates and normalizes query difference types', () => {
    expect(businessDateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(businessDateSchema.safeParse('2026-12-16').success).toBe(true);
    expect(normalizeQueryDifferenceType('missing_in_biller')).toBe(
      'MISSING_AT_BILLER',
    );
    expect(normalizeQueryDifferenceType('missing_in_paylink')).toBe(
      'MISSING_IN_PAYLINK',
    );
    expect(normalizeQueryDifferenceType('amount_mismatch')).toBe(
      'AMOUNT_MISMATCH',
    );
    expect(normalizeQueryDifferenceType('status_mismatch')).toBe(
      'STATUS_MISMATCH',
    );
  });
});
