import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  SettlementFileAdapter,
  SettlementFileIngestor,
  SettlementFileStore,
} from './settlement-file.port.js';
import { SettlementIngestionService } from './settlement-ingestion.service.js';

const csv =
  'reference,biller_reference,account_ref,amount,status,timestamp\n' +
  'PL-1,RCPT-1,ACCOUNT-1,350.00,PAID,2026-12-01T10:00:00Z\n';

describe('SettlementIngestionService', () => {
  it('parses with the biller adapter and persists the raw file and checksum', async () => {
    const parse = vi.fn(() => [
      {
        reference: 'PL-1',
        billerReference: 'RCPT-1',
        accountReference: 'ACCOUNT-1',
        amount: '350.00',
        status: 'PAID' as const,
        settledAt: '2026-12-01T10:00:00.000Z',
      },
    ]);
    const adapter: SettlementFileAdapter = {
      billerCode: 'AQUACO',
      parse,
    };
    const receipt = { id: 'file-1', itemCount: 1, duplicate: false };
    const ingest = vi.fn().mockResolvedValue(receipt);
    const store: SettlementFileStore = {
      hasFileForDate: vi.fn(),
      ingest,
      listReportsForDate: vi.fn(),
    };
    const service: SettlementFileIngestor = new SettlementIngestionService(
      store,
      [adapter],
    );

    await expect(
      service.ingest({
        billerCode: 'AQUACO',
        businessDate: '2026-12-01',
        fileName: 'aqua-2026-12-01.csv',
        content: csv,
      }),
    ).resolves.toEqual(receipt);

    expect(parse).toHaveBeenCalledWith(csv);
    expect(ingest).toHaveBeenCalledWith({
      billerCode: 'AQUACO',
      businessDate: '2026-12-01',
      fileName: 'aqua-2026-12-01.csv',
      content: csv,
      sha256: createHash('sha256').update(csv).digest('hex'),
      items: [
        {
          reference: 'PL-1',
          billerReference: 'RCPT-1',
          accountReference: 'ACCOUNT-1',
          amount: '350.00',
          status: 'PAID',
          settledAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    });
  });

  it('does not persist content when the biller file is invalid', async () => {
    const adapter: SettlementFileAdapter = {
      billerCode: 'AQUACO',
      parse: () => {
        throw new Error('Invalid settlement');
      },
    };
    const ingest = vi.fn();
    const store: SettlementFileStore = {
      hasFileForDate: vi.fn(),
      ingest,
      listReportsForDate: vi.fn(),
    };
    const service: SettlementFileIngestor = new SettlementIngestionService(
      store,
      [adapter],
    );

    await expect(
      service.ingest({
        billerCode: 'AQUACO',
        businessDate: '2026-12-01',
        fileName: 'aqua.csv',
        content: csv,
      }),
    ).rejects.toThrow('Invalid settlement');
    expect(ingest).not.toHaveBeenCalled();
  });
});
