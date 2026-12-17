import { describe, expect, it, vi } from 'vitest';
import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import type { ReconciliationPaymentPort } from '../../payments/index.js';
import type {
  ReconciliationDifferenceRecord,
  ReconciliationDifferenceStore,
} from './reconciliation-difference.port.js';
import { ReconciliationReportService } from './reconciliation-report.service.js';
import type { SettlementFileWithItems } from './settlement-file.port.js';

const sampleFile: SettlementFileWithItems = {
  id: 'file-1',
  billerCode: 'BILLER_A',
  businessDate: '2026-12-16',
  fileName: 'biller-a-2026-12-16.csv',
  items: [
    {
      reference: 'PL-MATCHED',
      billerReference: 'EXT-1',
      accountReference: 'ACC-1',
      amount: '100.00',
      status: 'PAID',
      settledAt: '2026-12-16T10:00:00.000Z',
    },
    {
      reference: 'PL-HC7',
      billerReference: 'EXT-2',
      accountReference: 'ACC-2',
      amount: '250.00',
      status: 'PAID',
      settledAt: '2026-12-16T11:00:00.000Z',
    },
  ],
};

function createDifferencesMock(): ReconciliationDifferenceStore {
  return {
    persistReportDifferences: vi.fn().mockResolvedValue(undefined),
    list: vi.fn(),
    review: vi.fn(),
  };
}

describe('ReconciliationReportService', () => {
  it('generates a read-only difference report using configured timezone and biller codes', async () => {
    const listFilesForDate = vi.fn().mockResolvedValue([sampleFile]);
    const listForBillerDate = vi.fn().mockResolvedValue([
      { reference: 'PL-MATCHED', amount: '100.00', status: 'COMPLETED' },
      { reference: 'PL-HC7', amount: '250.00', status: 'FAILED' },
    ]);
    const findBillerByCode = vi.fn().mockResolvedValue({
      id: 'biller-a-id',
      code: 'BILLER_A',
      name: 'Biller A',
      isActive: false,
    });
    const persistReportDifferences = vi.fn().mockResolvedValue(undefined);
    const differences: ReconciliationDifferenceStore = {
      persistReportDifferences,
      list: vi.fn(),
      review: vi.fn(),
    };
    const payments: ReconciliationPaymentPort = { listForBillerDate };
    const service = new ReconciliationReportService(
      { listFilesForDate },
      payments,
      { findBillerByCode },
      differences,
      ['BILLER_A', 'BILLER_B'],
      'Africa/Cairo',
    );

    const report = await service.generateReport('2026-12-16');

    expect(report).toMatchObject({
      businessDate: '2026-12-16',
      missingSettlementFiles: ['BILLER_B'],
      summary: {
        totalCompared: 2,
        matched: 1,
        differences: 1,
        statusMismatch: 1,
        supportFlagged: 1,
        failedButListed: 1,
      },
    });
    expect(findBillerByCode).toHaveBeenCalledWith('BILLER_A');
    expect(listForBillerDate).toHaveBeenCalledWith(
      'biller-a-id',
      '2026-12-16',
      'Africa/Cairo',
    );
    expect(persistReportDifferences).not.toHaveBeenCalled();
  });

  it('returns missing settlement files without querying payments when no files exist', async () => {
    const listForBillerDate = vi.fn();
    const differences = createDifferencesMock();
    const service = new ReconciliationReportService(
      { listFilesForDate: vi.fn().mockResolvedValue([]) },
      { listForBillerDate },
      { findBillerByCode: vi.fn() },
      differences,
      ['BILLER_A', 'BILLER_B'],
      'UTC',
    );

    await expect(service.generateReport('2026-12-16')).resolves.toMatchObject({
      businessDate: '2026-12-16',
      missingSettlementFiles: ['BILLER_A', 'BILLER_B'],
      billers: [],
      summary: { totalCompared: 0, matched: 0, differences: 0 },
    });
    expect(listForBillerDate).not.toHaveBeenCalled();
  });

  it('throws EntityNotFoundError when a settlement file biller is missing from catalog', async () => {
    const service = new ReconciliationReportService(
      { listFilesForDate: vi.fn().mockResolvedValue([sampleFile]) },
      { listForBillerDate: vi.fn() },
      { findBillerByCode: vi.fn().mockResolvedValue(null) },
      createDifferencesMock(),
      ['BILLER_A'],
      'UTC',
    );

    await expect(service.generateReport('2026-12-16')).rejects.toThrow(
      EntityNotFoundError,
    );
  });

  it('persists only non-matched differences when reconciling a date', async () => {
    const persistReportDifferences = vi.fn().mockResolvedValue(undefined);
    const differences: ReconciliationDifferenceStore = {
      persistReportDifferences,
      list: vi.fn(),
      review: vi.fn(),
    };
    const service = new ReconciliationReportService(
      { listFilesForDate: vi.fn().mockResolvedValue([sampleFile]) },
      {
        listForBillerDate: vi.fn().mockResolvedValue([
          { reference: 'PL-MATCHED', amount: '100.00', status: 'COMPLETED' },
          { reference: 'PL-HC7', amount: '250.00', status: 'FAILED' },
        ]),
      },
      {
        findBillerByCode: vi.fn().mockResolvedValue({
          id: 'biller-a-id',
          code: 'BILLER_A',
          name: 'Biller A',
          isActive: true,
        }),
      },
      differences,
      ['BILLER_A'],
      'Africa/Cairo',
    );

    await service.reconcileDate('2026-12-16', {
      actorId: 'admin-1',
      actorType: 'ADMIN',
    });

    expect(persistReportDifferences).toHaveBeenCalledWith({
      businessDate: '2026-12-16',
      actorId: 'admin-1',
      actorType: 'ADMIN',
      items: [
        {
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
        },
      ],
    });
  });

  it('reviews a difference item and throws EntityNotFoundError when missing', async () => {
    const record: ReconciliationDifferenceRecord = {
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
      status: 'reviewed',
      notes: 'Investigating with biller',
      reviewedBy: 'support-1',
      reviewedAt: new Date('2026-12-17T10:00:00.000Z'),
      createdAt: new Date('2026-12-17T08:00:00.000Z'),
      updatedAt: new Date('2026-12-17T10:00:00.000Z'),
    };
    const review = vi
      .fn()
      .mockResolvedValueOnce(record)
      .mockResolvedValueOnce(null);
    const differences: ReconciliationDifferenceStore = {
      persistReportDifferences: vi.fn(),
      list: vi.fn(),
      review,
    };

    const service = new ReconciliationReportService(
      { listFilesForDate: vi.fn() },
      { listForBillerDate: vi.fn() },
      { findBillerByCode: vi.fn() },
      differences,
      [],
      'UTC',
    );

    await expect(
      service.reviewDifference({
        id: 'diff-1',
        status: 'reviewed',
        notes: 'Investigating with biller',
        actorId: 'support-1',
      }),
    ).resolves.toEqual(record);

    await expect(
      service.reviewDifference({
        id: 'missing-id',
        status: 'resolved',
        actorId: 'support-1',
      }),
    ).rejects.toThrow(EntityNotFoundError);
  });
});
