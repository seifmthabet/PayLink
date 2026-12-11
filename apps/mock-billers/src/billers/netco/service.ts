import type { Db } from '../../db/connection.js';
import { businessDate } from '../../core/cairo-time.js';
import { parsePounds } from '../../core/money.js';
import { billerReference } from '../../core/ids.js';
import { getPayment, insertPayment } from '../../db/repositories.js';
import { hashRequest } from '../payment-service.js';
import { toCsv } from '../../settlement/csv.js';

interface ResultRow {
  reference: string;
  status: string;
  error_code: string;
  biller_reference: string;
}

export function acceptBatch(
  db: Db,
  input: {
    content: string;
    fileName: string | null;
    now: Date;
    readyAt: Date;
    tzBusiness: string;
  },
): { id: number; batchId: string; rows: number; resultAvailableAt: string } {
  const parsedRows = parseInput(input.content);
  const resultRows: ResultRow[] = [];
  const transaction = db.transaction(() => {
    for (const [reference, account, amountText] of parsedRows) {
      if (!reference || !account) {
        resultRows.push({
          reference,
          status: 'REFUSED',
          error_code: 'INVALID_REQUEST',
          biller_reference: '',
        });
        continue;
      }

      const previous = getPayment(db, 'NETCO', reference);
      if (previous !== undefined) {
        resultRows.push({
          reference,
          status: previous.status,
          error_code: previous.error_code ?? '',
          biller_reference: previous.biller_reference ?? '',
        });
        continue;
      }

      let amount = 0;
      let errorCode = '';
      try {
        amount = parsePounds(amountText);
        if (amount <= 0) errorCode = 'INVALID_AMOUNT';
      } catch {
        errorCode = 'INVALID_AMOUNT';
      }
      if (!errorCode && !['NC-5001', 'NC-5002'].includes(account)) {
        errorCode = 'ACCOUNT_NOT_FOUND';
      }

      const payment = insertPayment(db, {
        biller: 'NETCO',
        reference,
        accountRef: account,
        amountPiasters: Math.max(amount, 1),
        status: errorCode ? 'REFUSED' : 'PAID',
        errorCode: errorCode || null,
        requestHash: hashRequest('NETCO', account, amount),
        now: input.now.toISOString(),
        businessDate: businessDate(input.now, input.tzBusiness),
      });
      resultRows.push({
        reference,
        status: payment.status,
        error_code: payment.error_code ?? '',
        biller_reference: payment.biller_reference ?? '',
      });
    }

    const resultContent = toCsv(
      ['reference', 'status', 'error_code', 'biller_reference'],
      resultRows.map((row) => [
        row.reference,
        row.status,
        row.error_code,
        row.biller_reference,
      ]),
    );
    const inserted = db.prepare(
      `INSERT INTO batches (batch_id, file_name, content, received_at, ready_at, status, result_content)
       VALUES ('pending', ?, ?, ?, ?, 'RECEIVED', ?)`,
    );
    const result = inserted.run(
      input.fileName,
      input.content,
      input.now.toISOString(),
      input.readyAt.toISOString(),
      resultContent,
    );
    const id = Number(result.lastInsertRowid);
    const batchId = billerReference('NETCO', id);
    db.prepare('UPDATE batches SET batch_id = ? WHERE id = ?').run(batchId, id);
    return { id, batchId, resultContent };
  });
  const stored = transaction.immediate();
  return {
    id: stored.id,
    batchId: stored.batchId,
    rows: parsedRows.length,
    resultAvailableAt: input.readyAt.toISOString(),
  };
}

export function processBatches(db: Db, now: string): void {
  db.prepare(
    `UPDATE batches SET status = 'PROCESSED', ready_at = ?
     WHERE status = 'RECEIVED'`,
  ).run(now);
}

export function parseInput(content: string): string[][] {
  const lines = content.trimEnd().split(/\r?\n/);
  if (lines.length < 1 || lines[0] !== 'reference,account,amount') {
    throw new Error('Batch CSV must have header reference,account,amount');
  }
  return lines
    .slice(1)
    .filter(Boolean)
    .map((line) => {
      const columns = line.split(',');
      if (columns.length !== 3) return ['', '', ''];
      return columns;
    });
}
