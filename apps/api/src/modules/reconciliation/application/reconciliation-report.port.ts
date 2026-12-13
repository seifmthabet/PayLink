import type { SettlementBillerCode } from './settlement-file.port.js';
import type { SettlementMatch } from '../domain/reconciliation-report.js';

export interface BillerReconciliationReport {
  readonly billerCode: SettlementBillerCode;
  readonly fileName: string;
  readonly itemCount: number;
  readonly matches: readonly SettlementMatch[];
}

export interface DailyReconciliationReport {
  readonly businessDate: string;
  readonly missingSettlementFiles: readonly SettlementBillerCode[];
  readonly billers: readonly BillerReconciliationReport[];
}
