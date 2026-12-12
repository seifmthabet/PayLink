import { createHash } from 'node:crypto';
import type {
  SettlementFileAdapter,
  SettlementFileIngestor,
  SettlementFileReceipt,
  SettlementFileRequest,
  SettlementFileStore,
} from './settlement-file.port.js';

export class SettlementIngestionService implements SettlementFileIngestor {
  private readonly adaptersByBiller: ReadonlyMap<
    SettlementFileAdapter['billerCode'],
    SettlementFileAdapter
  >;

  constructor(
    private readonly store: SettlementFileStore,
    adapters: readonly SettlementFileAdapter[],
  ) {
    const adaptersByBiller = new Map<
      SettlementFileAdapter['billerCode'],
      SettlementFileAdapter
    >();
    for (const adapter of adapters) {
      if (adaptersByBiller.has(adapter.billerCode)) {
        throw new Error(
          `Duplicate settlement adapter for ${adapter.billerCode}`,
        );
      }
      adaptersByBiller.set(adapter.billerCode, adapter);
    }
    this.adaptersByBiller = adaptersByBiller;
  }

  async ingest(request: SettlementFileRequest): Promise<SettlementFileReceipt> {
    const adapter = this.adaptersByBiller.get(request.billerCode);
    if (!adapter) {
      throw new Error(
        `No settlement adapter registered for ${request.billerCode}`,
      );
    }

    const items = adapter.parse(request.content);
    const sha256 = createHash('sha256')
      .update(request.content, 'utf8')
      .digest('hex');
    return this.store.ingest({
      ...request,
      sha256,
      items,
    });
  }
}
