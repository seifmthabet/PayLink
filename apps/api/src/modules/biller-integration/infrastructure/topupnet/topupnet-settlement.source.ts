import { CsvSettlementSource } from '../settlement/csv-settlement.source.js';
import { readTopUpNetConfig, type TopUpNetConfig } from './topupnet.config.js';

export class TopUpNetSettlementSource extends CsvSettlementSource {
  constructor(config: Pick<TopUpNetConfig, 'baseUrl' | 'timeoutMs'> = readTopUpNetConfig()) {
    super('TOPUPNET', {
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
      settlementPath: '/v1/settlements',
      amountHeaders: ['amount'],
    });
  }
}
