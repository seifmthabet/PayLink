import type { BillerCode } from './biller-code.js';

const PREFIXES: Readonly<Record<BillerCode, string>> = {
  ELECTROCO: 'EC',
  AQUACO: 'AQ',
  TOPUPNET: 'TN',
  NETCO: 'NB',
};

/**
 * The biller's own reference for a record, built from the table row id:
 * `EC-000123`, `AQ-000045`, `TN-000017`, `NB-0001`. Deterministic, so the same
 * sequence of requests after a reset gives the same references.
 */
export function billerReference(biller: BillerCode, rowId: number): string {
  const width = biller === 'NETCO' ? 4 : 6;

  return `${PREFIXES[biller]}-${String(rowId).padStart(width, '0')}`;
}
