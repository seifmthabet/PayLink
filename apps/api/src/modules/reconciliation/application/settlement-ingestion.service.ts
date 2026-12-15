import { createHash } from 'node:crypto';
import type {
  SettlementFileIngestor,
  SettlementFileReceipt,
  SettlementFileRequest,
  SettlementFileStore,
} from './settlement-file.port.js';

export class SettlementIngestionService implements SettlementFileIngestor {
  constructor(private readonly store: SettlementFileStore) {}

  async ingest(request: SettlementFileRequest): Promise<SettlementFileReceipt> {
    const sha256 = createHash('sha256')
      .update(request.content, 'utf8')
      .digest('hex');
    return this.store.ingest({
      ...request,
      sha256,
    });
  }
}
