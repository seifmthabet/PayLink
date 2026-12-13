import { describe, expect, it, vi } from 'vitest';
import type {
  SettlementFileIngestor,
  SettlementFileStore,
  SettlementIngestionOptions,
  SettlementSourceClient,
} from '../application/settlement-file.port.js';
import { SettlementIngestionWorker } from './settlement-ingestion.worker.js';

describe('SettlementIngestionWorker', () => {
  it('fetches missing settlement files for the previous business date', async () => {
    const hasFileForDate = vi.fn().mockResolvedValue(false);
    const store: SettlementFileStore = {
      hasFileForDate,
      ingest: vi.fn(),
      listReportsForDate: vi.fn(),
    };
    const fetch = vi.fn().mockResolvedValue({
      fileName: 'settlement.csv',
      content: 'csv-content',
    });
    const client: SettlementSourceClient = {
      fetch,
    };
    const ingest = vi.fn().mockResolvedValue({
      id: 'file-1',
      itemCount: 1,
      duplicate: false,
    });
    const ingestion: SettlementFileIngestor = {
      ingest,
    };
    const options: SettlementIngestionOptions = {
      pollIntervalMs: 60_000,
      timeZone: 'Africa/Cairo',
    };
    const worker = new SettlementIngestionWorker(
      store,
      client,
      ingestion,
      options,
    );

    await worker.runOnce(new Date('2026-12-02T00:30:00.000Z'));

    expect(hasFileForDate).toHaveBeenCalledTimes(4);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(fetch).toHaveBeenCalledWith('ELECTROCO', '2026-12-01');
    expect(fetch).toHaveBeenCalledWith('AQUACO', '2026-12-01');
    expect(fetch).toHaveBeenCalledWith('TOPUPNET', '2026-12-01');
    expect(fetch).toHaveBeenCalledWith('NETCO', '2026-12-01');
    expect(ingest).toHaveBeenCalledTimes(4);
  });

  it('skips stored files and continues other billers when one source fails', async () => {
    const hasFileForDate = vi
      .fn()
      .mockImplementation((biller: string) =>
        Promise.resolve(biller === 'ELECTROCO'),
      );
    const store: SettlementFileStore = {
      hasFileForDate,
      ingest: vi.fn(),
      listReportsForDate: vi.fn(),
    };
    const fetch = vi
      .fn()
      .mockImplementation((biller: string) =>
        biller === 'AQUACO'
          ? Promise.reject(new Error('source unavailable'))
          : Promise.resolve({ fileName: 'settlement.csv', content: 'csv' }),
      );
    const client: SettlementSourceClient = {
      fetch,
    };
    const ingest = vi.fn().mockResolvedValue({
      id: 'file-1',
      itemCount: 0,
      duplicate: false,
    });
    const ingestion: SettlementFileIngestor = {
      ingest,
    };
    const worker = new SettlementIngestionWorker(store, client, ingestion, {
      pollIntervalMs: 60_000,
      timeZone: 'UTC',
    });

    await worker.runOnce(new Date('2026-12-02T12:00:00.000Z'));

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(fetch).not.toHaveBeenCalledWith('ELECTROCO', '2026-12-01');
    expect(ingest).toHaveBeenCalledTimes(2);
  });
});
