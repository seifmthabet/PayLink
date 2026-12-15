import { CsvSettlementSource } from '../settlement/csv-settlement.source.js';
import { readNetCoConfig, type NetCoConfig } from './netco.config.js';

export class NetCoSettlementSource extends CsvSettlementSource {
  constructor(config: Pick<NetCoConfig, 'baseUrl' | 'timeoutMs'> = readNetCoConfig()) {
    super('NETCO', {
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
      settlementPath: '/v1/settlements',
      amountHeaders: ['amount'],
    });
  }
}
