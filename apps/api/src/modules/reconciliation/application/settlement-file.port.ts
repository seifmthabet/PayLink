export const SETTLEMENT_FILE_STORE = Symbol('SETTLEMENT_FILE_STORE');
export const SETTLEMENT_FILE_INGESTOR = Symbol('SETTLEMENT_FILE_INGESTOR');
export const SETTLEMENT_SOURCE_CLIENT = Symbol('SETTLEMENT_SOURCE_CLIENT');
export const SETTLEMENT_INGESTION_OPTIONS = Symbol(
  'SETTLEMENT_INGESTION_OPTIONS',
);

export const SETTLEMENT_BILLER_CODES = [
  'ELECTROCO',
  'AQUACO',
  'TOPUPNET',
  'NETCO',
] as const;

export type SettlementBillerCode = (typeof SETTLEMENT_BILLER_CODES)[number];

export interface SettlementItemInput {
  readonly reference: string;
  readonly billerReference: string | null;
  readonly accountReference: string;
  readonly amount: string;
  readonly status: 'PAID' | 'REFUSED';
  readonly settledAt: string;
}

export interface SettlementFileAdapter {
  readonly billerCode: SettlementBillerCode;
  parse(content: string): readonly SettlementItemInput[];
}

export interface SettlementFileInput {
  readonly billerCode: SettlementBillerCode;
  readonly businessDate: string;
  readonly fileName: string;
  readonly content: string;
  readonly sha256: string;
  readonly items: readonly SettlementItemInput[];
}

export interface SettlementFileRequest {
  readonly billerCode: SettlementBillerCode;
  readonly businessDate: string;
  readonly fileName: string;
  readonly content: string;
}

export interface SettlementFileReceipt {
  readonly id: string;
  readonly itemCount: number;
  readonly duplicate: boolean;
}

export interface SettlementReportFile {
  readonly billerCode: SettlementBillerCode;
  readonly businessDate: string;
  readonly fileName: string;
  readonly items: readonly SettlementItemInput[];
}

export interface SettlementFileIngestor {
  ingest(input: SettlementFileRequest): Promise<SettlementFileReceipt>;
}

export interface SettlementFileStore {
  hasFileForDate(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<boolean>;
  ingest(input: SettlementFileInput): Promise<SettlementFileReceipt>;
  listReportsForDate(businessDate: string): Promise<SettlementReportFile[]>;
}

export interface SettlementSourceFile {
  readonly fileName: string;
  readonly content: string;
}

export interface SettlementSourceClient {
  fetch(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<SettlementSourceFile>;
}

export interface SettlementIngestionOptions {
  readonly pollIntervalMs: number;
  readonly timeZone: string;
}
