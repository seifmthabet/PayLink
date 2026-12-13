import type { NetCoBatchResultRow } from '../../application/netco-batch.port.js';

const RESULT_HEADER = [
  'reference',
  'status',
  'error_code',
  'biller_reference',
] as const;

export function toNetCoBatchCsv(
  rows: readonly { reference: string; account: string; amount: string }[],
): string {
  const values = [
    ['reference', 'account', 'amount'],
    ...rows.map((row) => [row.reference, row.account, row.amount]),
  ];
  return `${values.map((row) => row.map(csvCell).join(',')).join('\n')}\n`;
}

export function parseNetCoResultCsv(content: string): NetCoBatchResultRow[] {
  const records = parseCsv(content);
  if (!sameHeader(records[0])) {
    throw new Error('NetCo result CSV has an unexpected header');
  }

  const seen = new Set<string>();
  return records.slice(1).map((cells, index) => {
    if (cells.length !== 4 || !cells[0]) {
      throw new Error(`NetCo result CSV row ${index + 2} is malformed`);
    }
    if (seen.has(cells[0])) {
      throw new Error(
        `NetCo result CSV contains duplicate reference "${cells[0]}"`,
      );
    }
    seen.add(cells[0]);

    if (cells[1] !== 'PAID' && cells[1] !== 'REFUSED') {
      throw new Error(`NetCo returned an unsupported status for "${cells[0]}"`);
    }
    if (cells[1] === 'PAID' && !cells[3]) {
      throw new Error(`NetCo omitted the biller reference for "${cells[0]}"`);
    }

    return {
      reference: cells[0],
      status: cells[1],
      errorCode: cells[2] ?? '',
      billerReference: cells[3] ?? '',
    };
  });
}

function sameHeader(record: readonly string[] | undefined): boolean {
  return (
    record !== undefined &&
    record.length === RESULT_HEADER.length &&
    record.every((cell, index) => cell === RESULT_HEADER[index])
  );
}

function csvCell(value: string): string {
  return /[,"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function parseCsv(content: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let cell = '';
  let quoted = false;
  let quoteClosed = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (quoted) {
      if (character === '"') {
        if (content[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
          quoteClosed = true;
        }
      } else {
        cell += character;
      }
      continue;
    }

    if (quoteClosed) {
      if (character !== ',' && character !== '\r' && character !== '\n') {
        throw new Error('NetCo result CSV has data after a quoted field');
      }
      quoteClosed = false;
    } else if (character === '"') {
      if (cell !== '') {
        throw new Error(
          'NetCo result CSV has a quote inside an unquoted field',
        );
      }
      quoted = true;
      continue;
    }

    if (character === ',' && !quoted) {
      record.push(cell);
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && content[index + 1] === '\n') index += 1;
      record.push(cell);
      if (record.some((value) => value !== '')) records.push(record);
      record = [];
      cell = '';
    } else {
      cell += character;
    }
  }

  if (quoted)
    throw new Error('NetCo result CSV contains an unterminated quoted field');
  if (cell !== '' || record.length > 0) {
    record.push(cell);
    if (record.some((value) => value !== '')) records.push(record);
  }

  return records;
}
