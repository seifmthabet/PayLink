export const SETTLEMENT_SOURCE_REGISTRY = Symbol('SETTLEMENT_SOURCE_REGISTRY');

export interface SettlementItemInput {
  readonly reference: string;
  readonly billerReference: string | null;
  readonly accountReference: string;
  readonly amount: string;
  readonly status: 'PAID' | 'REFUSED';
  readonly settledAt: string;
}

export interface SettlementSourceFile {
  readonly fileName: string;
  readonly content: string;
  readonly items: readonly SettlementItemInput[];
}

/**
 * One biller's settlement source: fetches the provider's settlement file for a
 * business date, parses the provider wire format and returns canonical rows.
 * Provider URLs, paths, timeouts and CSV headers stay inside biller-integration.
 */
export interface SettlementSourcePort {
  readonly billerCode: string;
  fetch(businessDate: string): Promise<SettlementSourceFile>;
  parse(content: string): readonly SettlementItemInput[];
}

export class SettlementSourceRegistry {
  readonly sources: readonly SettlementSourcePort[];

  constructor(sources: readonly SettlementSourcePort[]) {
    const seen = new Set<string>();
    for (const source of sources) {
      if (seen.has(source.billerCode)) {
        throw new Error(
          `Duplicate settlement source for ${source.billerCode}`,
        );
      }
      seen.add(source.billerCode);
    }
    this.sources = sources;
  }

  byCode(billerCode: string): SettlementSourcePort | undefined {
    return this.sources.find((source) => source.billerCode === billerCode);
  }
}
