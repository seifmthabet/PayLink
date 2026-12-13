import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

export type AquaCoStubMode =
  | 'ACCEPT'
  | 'REFUSE'
  | 'NO_ANSWER'
  | 'SERVER_ERROR'
  | 'GARBAGE_BODY'
  | 'ENTITY_BODY'
  | 'DROP_CONNECTION';

export interface AquaCoStubRequest {
  readonly method: string;
  readonly path: string;
  readonly contentType: string | undefined;
  readonly body: string;
}

export interface AquaCoStub {
  readonly baseUrl: string;
  mode: AquaCoStubMode;
  delayMs: number;
  readonly requests: AquaCoStubRequest[];
  close(): Promise<void>;
}

interface StoredPayment {
  readonly accountNumber: string;
  readonly amount: string;
  readonly resultCode: string;
  readonly resultMessage: string;
  readonly receipt?: string;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
});

const BILLS = new Map([
  ['WA-100245', { amount: '120.50', name: 'Aqua Customer 245' }],
  ['WA-100246', { amount: '75.00', name: 'Aqua Customer 246' }],
  ['WA-100247', { amount: '0.00', name: 'Aqua Customer 247' }],
  ['WA-100250', { amount: '60.00', name: 'Aqua Customer 250' }],
]);

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export async function startAquaCoStub(
  options: { delayMs?: number } = {},
): Promise<AquaCoStub> {
  const requests: AquaCoStubRequest[] = [];
  const payments = new Map<string, StoredPayment>();
  let mode: AquaCoStubMode = 'ACCEPT';
  let delayMs = options.delayMs ?? 250;
  let receipts = 0;

  const server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const body = await readBody(req);
    requests.push({
      method: req.method ?? '',
      path: req.url ?? '',
      contentType: req.headers['content-type'],
      body,
    });

    const behavior = mode;
    if (behavior === 'NO_ANSWER') await sleep(delayMs);
    if (behavior === 'DROP_CONNECTION') {
      req.socket.destroy();
      return;
    }
    if (behavior === 'SERVER_ERROR') {
      res.writeHead(503).end();
      return;
    }
    if (behavior === 'GARBAGE_BODY') {
      res.writeHead(200, { 'content-type': 'text/xml' }).end('<not-xml');
      return;
    }
    if (behavior === 'ENTITY_BODY') {
      res
        .writeHead(200, { 'content-type': 'text/xml' })
        .end(
          '<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><PayBillResponse xmlns="urn:aquaco:billing:v1"><ResultCode>0</ResultCode><AquaReceipt>&x;</AquaReceipt></PayBillResponse></soap:Body></soap:Envelope>',
        );
      return;
    }

    const operation = readOperation(body);
    if (operation === undefined) {
      sendSoap(res, 'GetBillResponse', {
        ResultCode: 'AQ-105',
        ResultMessage: 'Invalid request',
      });
      return;
    }

    if (operation.name === 'GetBillRequest') {
      const account = operation.fields.AccountNumber ?? '';
      const bill = BILLS.get(account);
      if (!bill) {
        sendSoap(res, 'GetBillResponse', {
          ResultCode: 'AQ-101',
          ResultMessage: 'Account not found',
        });
        return;
      }
      sendSoap(res, 'GetBillResponse', {
        ResultCode: '0',
        ResultMessage: 'OK',
        AccountNumber: account,
        CustomerName: bill.name,
        OutstandingAmount: bill.amount,
        DueDate: '2026-12-20',
      });
      return;
    }

    if (operation.name === 'PayBillRequest') {
      const reference = operation.fields.Reference ?? '';
      const account = operation.fields.AccountNumber ?? '';
      const amount = operation.fields.Amount ?? '';
      let payment = payments.get(reference);

      if (
        payment &&
        (payment.accountNumber !== account || payment.amount !== amount)
      ) {
        sendSoap(res, 'PayBillResponse', {
          ResultCode: 'AQ-104',
          ResultMessage: 'Reference reused with different details',
          Reference: reference,
        });
        return;
      }

      if (!payment) {
        const bill = BILLS.get(account);
        const resultCode =
          behavior === 'REFUSE'
            ? 'AQ-199'
            : !bill
              ? 'AQ-101'
              : bill.amount === '0.00'
                ? 'AQ-103'
                : account === 'WA-100250'
                  ? 'AQ-106'
                  : compareAmounts(amount, bill.amount) > 0
                    ? 'AQ-102'
                    : '0';
        payment = {
          accountNumber: account,
          amount,
          resultCode,
          resultMessage: resultCode === '0' ? 'OK' : resultCode,
          ...(resultCode === '0'
            ? { receipt: `AQ-${String(++receipts).padStart(6, '0')}` }
            : {}),
        };
        payments.set(reference, payment);
      }

      sendSoap(res, 'PayBillResponse', {
        ResultCode: payment.resultCode,
        ResultMessage: payment.resultMessage,
        Reference: reference,
        AquaReceipt: payment.receipt ?? '',
        PaidAmount: payment.amount,
        PaidAt: payment.resultCode === '0' ? '2026-12-12T10:00:00.000Z' : '',
      });
      return;
    }

    const reference = operation.fields.Reference ?? '';
    const payment = payments.get(reference);
    if (!payment) {
      sendSoap(res, 'GetPaymentStatusResponse', {
        ResultCode: 'AQ-110',
        ResultMessage: 'Payment reference not found',
        Reference: reference,
      });
      return;
    }
    sendSoap(res, 'GetPaymentStatusResponse', {
      ResultCode: payment.resultCode,
      ResultMessage: payment.resultMessage,
      Reference: reference,
      AquaReceipt: payment.receipt ?? '',
      PaidAmount: payment.amount,
      PaidAt: payment.resultCode === '0' ? '2026-12-12T10:00:00.000Z' : '',
    });
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    get mode(): AquaCoStubMode {
      return mode;
    },
    set mode(value: AquaCoStubMode) {
      mode = value;
    },
    get delayMs(): number {
      return delayMs;
    },
    set delayMs(value: number) {
      delayMs = value;
    },
    close(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

function readOperation(xml: string):
  | {
      readonly name:
        'GetBillRequest' | 'PayBillRequest' | 'GetPaymentStatusRequest';
      readonly fields: Record<string, string>;
    }
  | undefined {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    return undefined;
  }

  const parsed = parser.parse(xml) as Record<string, unknown>;
  const envelope = asRecord(parsed.Envelope);
  const body = asRecord(envelope?.Body);
  if (!body) return undefined;

  for (const name of [
    'GetBillRequest',
    'PayBillRequest',
    'GetPaymentStatusRequest',
  ] as const) {
    const operation = asRecord(body[name]);
    if (operation) {
      return {
        name,
        fields: Object.fromEntries(
          Object.entries(operation).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        ),
      };
    }
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function compareAmounts(left: string, right: string): number {
  const toMinorUnits = (value: string): number => {
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
    if (!match) return Number.POSITIVE_INFINITY;
    return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  };
  return toMinorUnits(left) - toMinorUnits(right);
}

function sendSoap(
  res: ServerResponse,
  operation: string,
  fields: Readonly<Record<string, string>>,
): void {
  const elements = Object.entries(fields)
    .map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`)
    .join('');
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${operation} xmlns="urn:aquaco:billing:v1">${elements}</${operation}></soap:Body></soap:Envelope>`;
  res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8' }).end(xml);
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.once('error', reject);
  });
}
