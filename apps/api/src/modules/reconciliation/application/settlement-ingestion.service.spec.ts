import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type {
  SettlementFileIngestor,
  SettlementFileStore,
} from './settlement-file.port.js';
import { SettlementIngestionService } from './settlement-ingestion.service.js';

const items = [
  {
    reference: 'PL-1',
    billerReference: 'RCPT-1',
    accountReference: 'ACCOUNT-1',
    amount: '350.00',
    status: 'PAID' as const,
    settledAt: '2026-12-01T10:00:00.000Z',
  },
];

describe('SettlementIngestionService', () => {
  it('hashes the source file and persists its normalized rows', async () => {
    const content = 'raw settlement file content';
    const receipt = { id: 'file-1', itemCount: 1, duplicate: false };
    const ingest = vi.fn().mockResolvedValue(receipt);
    const store: SettlementFileStore = {
      hasFileForDate: vi.fn(),
      ingest,
      listItemsForDate: vi.fn(),
      listFilesForDate: vi.fn(),
    };
    const service: SettlementFileIngestor = new SettlementIngestionService(
      store,
    );

    await expect(
      service.ingest({
        billerCode: 'TESTBILLER',
        businessDate: '2026-12-01',
        fileName: 'source-2026-12-01.csv',
        content,
        items,
      }),
    ).resolves.toEqual(receipt);

    expect(ingest).toHaveBeenCalledWith({
      billerCode: 'TESTBILLER',
      businessDate: '2026-12-01',
      fileName: 'source-2026-12-01.csv',
      content,
      sha256: createHash('sha256').update(content).digest('hex'),
      items,
    });
  });

  it('propagates store failures', async () => {
    const store: SettlementFileStore = {
      hasFileForDate: vi.fn(),
      ingest: vi.fn().mockRejectedValue(new Error('store unavailable')),
      listItemsForDate: vi.fn(),
      listFilesForDate: vi.fn(),
    };
    const service = new SettlementIngestionService(store);

    await expect(
      service.ingest({
        billerCode: 'TESTBILLER',
        businessDate: '2026-12-01',
        fileName: 'source.csv',
        content: 'content',
        items: [],
      }),
    ).rejects.toThrow('store unavailable');
  });
});
