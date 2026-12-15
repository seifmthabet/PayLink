import { CsvSettlementSource } from '../settlement/csv-settlement.source.js';
import { readAquaCoConfig, type AquaCoConfig } from './aquaco.config.js';

export class AquaCoSettlementSource extends CsvSettlementSource {
  constructor(config: Pick<AquaCoConfig, 'baseUrl' | 'timeoutMs'> = readAquaCoConfig()) {
    super('AQUACO', {
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
      settlementPath: '/settlements',
      amountHeaders: ['amount'],
    });
  }
}
