import { CsvSettlementSource } from '../settlement/csv-settlement.source.js';
import { readElectroCoConfig, type ElectroCoConfig } from './electroco.config.js';

export class ElectroCoSettlementSource extends CsvSettlementSource {
  constructor(config: Pick<ElectroCoConfig, 'baseUrl' | 'timeoutMs'> = readElectroCoConfig()) {
    super('ELECTROCO', {
      baseUrl: config.baseUrl,
      timeoutMs: config.timeoutMs,
      settlementPath: '/v1/settlements',
      amountHeaders: ['amount', 'amount_piasters'],
    });
  }
}
