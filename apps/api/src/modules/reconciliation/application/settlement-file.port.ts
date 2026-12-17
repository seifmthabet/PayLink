import type { SettlementItemInput } from '../../biller-integration/index.js';

export type { SettlementItemInput };

export const SETTLEMENT_FILE_STORE = Symbol('SETTLEMENT_FILE_STORE');
export const SETTLEMENT_FILE_INGESTOR = Symbol('SETTLEMENT_FILE_INGESTOR');
export const SETTLEMENT_INGESTION_OPTIONS = Symbol(
  'SETTLEMENT_INGESTION_OPTIONS',
);

export type SettlementBillerCode = string;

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
  readonly items: readonly SettlementItemInput[];
}

export interface SettlementFileReceipt {
  readonly id: string;
  readonly itemCount: number;
  readonly duplicate: boolean;
}

export interface SettlementFileIngestor {
  ingest(input: SettlementFileRequest): Promise<SettlementFileReceipt>;
}

export interface SettlementFileWithItems {
  readonly id: string;
  readonly billerCode: SettlementBillerCode;
  readonly businessDate: string;
  readonly fileName: string;
  readonly items: readonly SettlementItemInput[];
}

export interface SettlementFileStore {
  hasFileForDate(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<boolean>;
  ingest(input: SettlementFileInput): Promise<SettlementFileReceipt>;
  listItemsForDate(
    billerCode: SettlementBillerCode,
    businessDate: string,
  ): Promise<readonly SettlementItemInput[]>;
  listFilesForDate(
    businessDate: string,
  ): Promise<readonly SettlementFileWithItems[]>;
}

export interface SettlementIngestionOptions {
  readonly pollIntervalMs: number;
  readonly timeZone: string;
}
