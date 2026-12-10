import type { Db } from '../db/connection.js';
import { formatPounds } from '../core/money.js';
import type { BillerCode } from '../core/biller-code.js';
import { toCsv } from './csv.js';

interface SettlementRow {
  reference: string;
  biller_reference: string | null;
  account_ref: string;
  amount_piasters: number;
  status: string;
  timestamp: string;
}

export function buildSettlement(
  db: Db,
  biller: BillerCode,
  date: string,
  version: 'v1' | 'v2' = 'v1',
): string {
  const rows = db
    .prepare(
      `SELECT reference, biller_reference, account_ref, amount_piasters,
              status, completed_at AS timestamp
       FROM payments
       WHERE biller = ? AND business_date = ? AND status = 'PAID'
       ORDER BY timestamp, reference`,
    )
    .all(biller, date) as SettlementRow[];
  const overrides = db
    .prepare(
      `SELECT mode, reference, account_ref, amount_piasters, status, biller_reference
       FROM settlement_overrides WHERE biller = ? AND business_date = ?
       ORDER BY id`,
    )
    .all(biller, date) as Array<{
    mode: 'ADD' | 'REMOVE' | 'REPLACE';
    reference: string;
    account_ref: string | null;
    amount_piasters: number | null;
    status: string | null;
    biller_reference: string | null;
  }>;

  for (const override of overrides) {
    const index = rows.findIndex((row) => row.reference === override.reference);
    if (override.mode === 'REMOVE') {
      if (index >= 0) rows.splice(index, 1);
      continue;
    }

    if (override.mode === 'REPLACE') {
      if (index >= 0) {
        rows[index] = {
          ...rows[index],
          account_ref: override.account_ref ?? rows[index].account_ref,
          amount_piasters:
            override.amount_piasters ?? rows[index].amount_piasters,
          status: override.status ?? rows[index].status,
          biller_reference:
            override.biller_reference ?? rows[index].biller_reference,
        };
      }
      continue;
    }

    if (index < 0) {
      rows.push({
        reference: override.reference,
        biller_reference: override.biller_reference,
        account_ref: override.account_ref ?? '',
        amount_piasters: override.amount_piasters ?? 0,
        status: override.status ?? 'PAID',
        timestamp: `${date}T00:00:00.000Z`,
      });
    }
  }

  rows.sort(
    (a, b) =>
      a.timestamp.localeCompare(b.timestamp) ||
      a.reference.localeCompare(b.reference),
  );
  const amountHeader =
    biller === 'ELECTROCO' && version === 'v2' ? 'amount_piasters' : 'amount';
  return toCsv(
    [
      'reference',
      'biller_reference',
      'account_ref',
      amountHeader,
      'status',
      'timestamp',
    ],
    rows.map((row) => [
      row.reference,
      row.biller_reference,
      row.account_ref,
      amountHeader === 'amount_piasters'
        ? row.amount_piasters
        : formatPounds(row.amount_piasters),
      row.status,
      row.timestamp,
    ]),
  );
}
