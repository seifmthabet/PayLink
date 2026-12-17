import { describe, expect, it, vi } from 'vitest';
import {
  SettlementSourceRegistry,
  type SettlementSourceFile,
  type SettlementSourcePort,
} from '../../biller-integration/index.js';
import type {
  SettlementFileIngestor,
  SettlementFileStore,
  SettlementIngestionOptions,
} from '../application/settlement-file.port.js';
import { SettlementIngestionWorker } from './settlement-ingestion.worker.js';

function source(
  billerCode: string,
  fetchFile: (businessDate: string) => Promise<SettlementSourceFile>,
): SettlementSourcePort {
  return {
    billerCode,
    fetch: fetchFile,
    parse: () => [],
  };
}

describe('SettlementIngestionWorker', () => {
  it('fetches missing settlement files for the previous business date', async () => {
    const hasFileForDate = vi.fn().mockResolvedValue(false);
    const ingest = vi.fn().mockResolvedValue({
      id: 'file-1',
      itemCount: 1,
      duplicate: false,
    });
    const store: SettlementFileStore = {
      hasFileForDate,
      ingest: vi.fn(),
      listItemsForDate: vi.fn(),
      listFilesForDate: vi.fn(),
    };
    const items = [
      {
        reference: 'PL-1',
        billerReference: null,
        accountReference: 'ACCOUNT-1',
        amount: '10.00',
        status: 'PAID' as const,
        settledAt: '2026-12-01T10:00:00.000Z',
      },
    ];
    const sourceFile = (billerCode: string): SettlementSourceFile => ({
      fileName: `${billerCode}.csv`,
      content: 'csv-content',
      items,
    });
    const alphaFetch = vi.fn().mockResolvedValue(sourceFile('ALPHA'));
    const betaFetch = vi.fn().mockResolvedValue(sourceFile('BETA'));
    const ingestion: SettlementFileIngestor = {
      ingest,
    };
    const options: SettlementIngestionOptions = {
      pollIntervalMs: 60_000,
      timeZone: 'Africa/Cairo',
    };
    const worker = new SettlementIngestionWorker(
      store,
      new SettlementSourceRegistry([
        source('ALPHA', alphaFetch),
        source('BETA', betaFetch),
      ]),
      ingestion,
      options,
    );

    await worker.runOnce(new Date('2026-12-02T00:30:00.000Z'));

    expect(hasFileForDate).toHaveBeenCalledTimes(2);
    expect(alphaFetch).toHaveBeenCalledWith('2026-12-01');
    expect(betaFetch).toHaveBeenCalledWith('2026-12-01');
    expect(ingest).toHaveBeenCalledWith({
      billerCode: 'ALPHA',
      businessDate: '2026-12-01',
      fileName: 'ALPHA.csv',
      content: 'csv-content',
      items,
    });
    expect(ingest).toHaveBeenCalledTimes(2);
  });

  it('skips stored files and continues other billers when one source fails', async () => {
    const hasFileForDate = vi
      .fn()
      .mockImplementation((biller: string) =>
        Promise.resolve(biller === 'ALPHA'),
      );
    const store: SettlementFileStore = {
      hasFileForDate,
      ingest: vi.fn(),
      listItemsForDate: vi.fn(),
      listFilesForDate: vi.fn(),
    };
    const alphaFetch = vi.fn();
    const betaFetch = vi.fn().mockRejectedValue(new Error('down'));
    const gammaFetch = vi.fn().mockResolvedValue({
      fileName: 'GAMMA.csv',
      content: 'csv',
      items: [],
    });
    const ingest = vi.fn().mockResolvedValue({
      id: 'file-1',
      itemCount: 0,
      duplicate: false,
    });
    const ingestion: SettlementFileIngestor = {
      ingest,
    };
    const worker = new SettlementIngestionWorker(
      store,
      new SettlementSourceRegistry([
        source('ALPHA', alphaFetch),
        source('BETA', betaFetch),
        source('GAMMA', gammaFetch),
      ]),
      ingestion,
      {
        pollIntervalMs: 60_000,
        timeZone: 'UTC',
      },
    );

    await worker.runOnce(new Date('2026-12-02T12:00:00.000Z'));

    expect(alphaFetch).not.toHaveBeenCalled();
    expect(betaFetch).toHaveBeenCalledTimes(1);
    expect(gammaFetch).toHaveBeenCalledTimes(1);
    expect(ingest).toHaveBeenCalledTimes(1);
    expect(ingest).toHaveBeenCalledWith(
      expect.objectContaining({ billerCode: 'GAMMA' }),
    );
  });

  it('rejects a registry with duplicate biller codes', () => {
    const make = () =>
      source('ALPHA', vi.fn().mockResolvedValue({
        fileName: 'x.csv',
        content: '',
        items: [],
      }));

    expect(() => new SettlementSourceRegistry([make(), make()])).toThrow(
      'Duplicate settlement source for ALPHA',
    );
  });
});
