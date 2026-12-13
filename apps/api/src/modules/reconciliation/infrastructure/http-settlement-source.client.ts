import type {
  SettlementBillerCode,
  SettlementSourceClient,
  SettlementSourceFile,
} from '../application/settlement-file.port.js';
import type { SettlementIngestionConfig } from './settlement-ingestion.config.js';

const SETTLEMENT_PATHS: Readonly<Record<SettlementBillerCode, string>> = {
  ELECTROCO: '/v1/settlements',
  AQUACO: '/settlements',
  TOPUPNET: '/v1/settlements',
  NETCO: '/v1/settlements',
};

export class HttpSettlementSourceClient implements SettlementSourceClient {
  constructor(private readonly config: SettlementIngestionConfig) {}

  async fetch(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<SettlementSourceFile> {
    const url = new URL(
      SETTLEMENT_PATHS[billerCode],
      `${this.config.baseUrls[billerCode]}/`,
    );
    url.searchParams.set('date', businessDate);

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'text/csv' },
      signal: AbortSignal.timeout(this.config.timeoutMs),
      redirect: 'manual',
    });
    if (!response.ok) {
      throw new Error(
        `${billerCode} settlement request returned HTTP ${response.status}`,
      );
    }

    const contentType = response.headers
      .get('content-type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase();
    if (contentType !== 'text/csv') {
      throw new Error(
        `${billerCode} settlement response must use text/csv content type`,
      );
    }

    return {
      fileName: `${billerCode.toLowerCase()}-${businessDate}.csv`,
      content: await response.text(),
    };
  }
}
