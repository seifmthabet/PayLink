import type {
  SettlementItemInput,
  SettlementSourceFile,
  SettlementSourcePort,
} from '../../application/settlement-source.port.js';

const COMMON_HEADER = ['reference', 'biller_reference', 'account_ref'] as const;
const SETTLEMENT_TAIL = ['status', 'timestamp'] as const;

export interface CsvSettlementSourceOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly settlementPath: string;
  readonly amountHeaders: readonly string[];
}

export abstract class CsvSettlementSource implements SettlementSourcePort {
  protected constructor(
    readonly billerCode: string,
    private readonly options: CsvSettlementSourceOptions,
  ) {}

  async fetch(businessDate: string): Promise<SettlementSourceFile> {
    const url = new URL(
      this.options.settlementPath,
      `${this.options.baseUrl}/`,
    );
    url.searchParams.set('date', businessDate);

    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'text/csv' },
      signal: AbortSignal.timeout(this.options.timeoutMs),
      redirect: 'manual',
    });
    if (!response.ok) {
      throw new Error(
        `${this.billerCode} settlement request returned HTTP ${response.status}`,
      );
    }

    const contentType = response.headers
      .get('content-type')
      ?.split(';', 1)[0]
      ?.trim()
      .toLowerCase();
    if (contentType !== 'text/csv') {
      throw new Error(
        `${this.billerCode} settlement response must use text/csv content type`,
      );
    }

    const content = await response.text();
    return {
      fileName: `${this.billerCode.toLowerCase()}-${businessDate}.csv`,
      content,
      items: this.parse(content),
    };
  }

  parse(content: string): readonly SettlementItemInput[] {
    const records = parseCsv(content);
    const header = records[0];
    if (!header || !this.matchesHeader(header)) {
      throw new Error(
        `${this.billerCode} settlement CSV has an unexpected header`,
      );
    }

    const amountIndex = header[3] === 'amount' ? 'decimal' : 'piasters';
    const seenReferences = new Set<string>();

    return records.slice(1).map((cells, rowIndex) => {
      if (cells.length !== 6) {
        throw new Error(
          `${this.billerCode} settlement CSV row ${rowIndex + 2} must have six columns`,
        );
      }

      const [
        reference,
        billerReference,
        accountReference,
        rawAmount,
        status,
        rawSettledAt,
      ] = cells.map((cell) => cell.trim());
      if (!reference || !accountReference) {
        throw new Error(
          `${this.billerCode} settlement CSV row ${rowIndex + 2} is missing a reference or account`,
        );
      }
      if (seenReferences.has(reference)) {
        throw new Error(
          `${this.billerCode} settlement CSV contains duplicate reference "${reference}"`,
        );
      }
      seenReferences.add(reference);

      if (status !== 'PAID' && status !== 'REFUSED') {
        throw new Error(
          `${this.billerCode} settlement CSV has an unsupported status for "${reference}"`,
        );
      }

      return {
        reference,
        billerReference: billerReference || null,
        accountReference,
        amount:
          amountIndex === 'decimal'
            ? normalizeDecimalAmount(rawAmount, reference)
            : normalizePiasters(rawAmount, reference),
        status,
        settledAt: normalizeTimestamp(rawSettledAt, reference),
      };
    });
  }

  private matchesHeader(header: readonly string[]): boolean {
    return (
      header.length === 6 &&
      COMMON_HEADER.every((value, index) => header[index] === value) &&
      this.options.amountHeaders.includes(header[3] ?? '') &&
      SETTLEMENT_TAIL.every((value, index) => header[index + 4] === value)
    );
  }
}

function normalizeDecimalAmount(value: string, reference: string): string {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) {
    throw new Error(`Settlement amount for "${reference}" is invalid`);
  }

  const [whole, fraction = ''] = value.split('.');
  const normalizedWhole = (whole ?? '').replace(/^0+(?=\d)/, '');
  if (normalizedWhole.length > 17) {
    throw new Error(
      `Settlement amount for "${reference}" exceeds NUMERIC(19,2)`,
    );
  }
  const amount = `${normalizedWhole}.${fraction.padEnd(2, '0')}`;
  if (/^0+\.00$/.test(amount)) {
    throw new Error(`Settlement amount for "${reference}" must be positive`);
  }
  return amount;
}

function normalizePiasters(value: string, reference: string): string {
  if (!/^\d{1,19}$/.test(value) || /^0+$/.test(value)) {
    throw new Error(`Settlement piasters for "${reference}" is invalid`);
  }

  const digits = value.padStart(3, '0');
  const whole = (digits.slice(0, -2) || '0').replace(/^0+(?=\d)/, '');
  return `${whole}.${digits.slice(-2)}`;
}

function normalizeTimestamp(value: string, reference: string): string {
  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/,
  );
  if (!match) {
    throw new Error(`Settlement timestamp for "${reference}" is invalid`);
  }
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const calendarDate = new Date(0);
  calendarDate.setUTCFullYear(year, month - 1, day);
  if (
    year === 0 ||
    calendarDate.getUTCFullYear() !== year ||
    calendarDate.getUTCMonth() !== month - 1 ||
    calendarDate.getUTCDate() !== day
  ) {
    throw new Error(`Settlement timestamp for "${reference}" is invalid`);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Settlement timestamp for "${reference}" is invalid`);
  }
  return parsed.toISOString();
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
        throw new Error('Settlement CSV has data after a quoted field');
      }
      quoteClosed = false;
    } else if (character === '"') {
      if (cell !== '') {
        throw new Error('Settlement CSV has a quote inside an unquoted field');
      }
      quoted = true;
      continue;
    }

    if (character === ',') {
      record.push(cell);
      cell = '';
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && content[index + 1] === '\n') index += 1;
      record.push(cell);
      if (record.some((value) => value !== '')) records.push(record);
      record = [];
      cell = '';
    } else {
      cell += character;
    }
  }

  if (quoted) {
    throw new Error('Settlement CSV contains an unterminated quoted field');
  }
  if (cell !== '' || record.length > 0) {
    record.push(cell);
    if (record.some((value) => value !== '')) records.push(record);
  }

  if (records[0]?.[0]?.startsWith('\uFEFF')) {
    records[0][0] = records[0][0].slice(1);
  }
  return records;
}
