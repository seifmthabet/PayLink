import { describe, expect, it, vi } from 'vitest';
import type { PaymentReconciliationReadPort } from '../../payments/index.js';
import { ReconciliationReportService } from './reconciliation-report.service.js';
import type { SettlementReportFile } from './settlement-file.port.js';

const reportFile: SettlementReportFile = {
  billerCode: 'AQUACO',
  businessDate: '2026-12-12',
  fileName: 'aqua-2026-12-12.csv',
  items: [
    {
      reference: 'PL-1',
      billerReference: 'AQUA-1',
      accountReference: 'account-1',
      amount: '100.00',
      status: 'PAID',
      settledAt: '2026-12-12T10:00:00.000Z',
    },
  ],
};

describe('ReconciliationReportService', () => {
  it('generates a report using business-timezone boundaries and read-only ports', async () => {
    const listReportsForDate = vi.fn().mockResolvedValue([reportFile]);
    const listForReconciliation = vi.fn().mockResolvedValue([
      {
        id: 'payment-1',
        reference: 'PL-1',
        amount: '100.0',
        status: 'COMPLETED',
        updatedAt: new Date('2026-12-12T08:00:00.000Z'),
      },
    ]);
    const findBillerIdentityByCode = vi.fn().mockResolvedValue({
      id: 'biller-1',
      code: 'AQUACO',
      name: 'AquaCo',
      isActive: false,
    });
    const payments: PaymentReconciliationReadPort = {
      listForReconciliation,
    };
    const service = new ReconciliationReportService(
      { listReportsForDate },
      payments,
      { findBillerIdentityByCode },
      'Africa/Cairo',
    );

    await expect(service.execute('2026-12-12')).resolves.toMatchObject({
      businessDate: '2026-12-12',
      missingSettlementFiles: ['ELECTROCO', 'TOPUPNET', 'NETCO'],
      billers: [
        {
          billerCode: 'AQUACO',
          fileName: reportFile.fileName,
          matches: [
            {
              reference: 'PL-1',
              classification: 'MATCHED',
              differences: [],
              supportFlagged: false,
            },
          ],
        },
      ],
    });
    expect(listReportsForDate).toHaveBeenCalledWith('2026-12-12');
    expect(findBillerIdentityByCode).toHaveBeenCalledWith('AQUACO');
    expect(listForReconciliation).toHaveBeenCalledWith({
      billerId: 'biller-1',
      references: ['PL-1'],
      updatedAtFrom: new Date('2026-12-11T22:00:00.000Z'),
      updatedAtTo: new Date('2026-12-12T22:00:00.000Z'),
    });
  });

  it('returns missing files without attempting payment reads', async () => {
    const listForReconciliation = vi.fn();
    const service = new ReconciliationReportService(
      { listReportsForDate: vi.fn().mockResolvedValue([]) },
      { listForReconciliation },
      { findBillerIdentityByCode: vi.fn() },
      'UTC',
    );

    await expect(service.execute('2026-12-12')).resolves.toEqual({
      businessDate: '2026-12-12',
      missingSettlementFiles: ['ELECTROCO', 'AQUACO', 'TOPUPNET', 'NETCO'],
      billers: [],
    });
    expect(listForReconciliation).not.toHaveBeenCalled();
  });

  it('uses the correct shorter UTC range across the Cairo daylight-saving transition', async () => {
    const listForReconciliation = vi.fn().mockResolvedValue([]);
    const service = new ReconciliationReportService(
      {
        listReportsForDate: vi.fn().mockResolvedValue([reportFile]),
      },
      { listForReconciliation },
      {
        findBillerIdentityByCode: vi.fn().mockResolvedValue({
          id: 'biller-1',
          code: 'AQUACO',
          name: 'AquaCo',
          isActive: true,
        }),
      },
      'Africa/Cairo',
    );

    await service.execute('2026-04-24');

    expect(listForReconciliation).toHaveBeenCalledWith(
      expect.objectContaining({
        updatedAtFrom: new Date('2026-04-23T22:00:00.000Z'),
        updatedAtTo: new Date('2026-04-24T21:00:00.000Z'),
      }),
    );
  });
});
