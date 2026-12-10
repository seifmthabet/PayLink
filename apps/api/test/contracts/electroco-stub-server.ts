import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A tiny in-process ElectroCo v1 server for adapter tests. It speaks the same
 * contract as the mock in `apps/mock-billers` (see docs/design/electroco-v1-contract.md),
 * so the adapter specs run fast with no other process. The same contract suite
 * can also run against the real mock (test/electroco-mock.e2e-spec.ts).
 */

/**
 * How the stub behaves for the requests that arrive next.
 * - ACCEPT: normal behavior.
 * - REFUSE: every payment is refused with a code the adapter does not know.
 * - NO_ANSWER: waits `delayMs` before answering, then still processes the
 *   request, like a real biller that is merely slow.
 * - SERVER_ERROR: HTTP 500. GARBAGE_BODY: HTTP 200 with a body that is not JSON.
 * - DROP_CONNECTION: closes the connection without answering.
 * - BAD_REQUEST: HTTP 400 for payments. REDIRECT: HTTP 307 to another host.
 */
export type StubMode =
  | 'ACCEPT'
  | 'REFUSE'
  | 'NO_ANSWER'
  | 'SERVER_ERROR'
  | 'GARBAGE_BODY'
  | 'DROP_CONNECTION'
  | 'BAD_REQUEST'
  | 'REDIRECT';

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: unknown;
}

export interface ElectroCoStub {
  readonly baseUrl: string;
  mode: StubMode;
  /** Every request received, in order, including the ones that were delayed. */
  readonly requests: RecordedRequest[];
  /** Resolves when no request is still being handled. */
  waitForIdle(): Promise<void>;
  close(): Promise<void>;
}

/** The meters the stub knows, with the amount due in piasters. */
const BILLS = new Map<string, number>([
  ['12345678', 20000],
  ['55550000', 150000],
  ['10000001', 35000],
]);

type Payment = { reference: string; meterNumber: string; cents: number } & (
  | { status: 'PAID'; electroRef: string }
  | { status: 'REFUSED'; errorCode: string; message: string }
);

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function startElectroCoStub(
  options: { delayMs?: number } = {},
): Promise<ElectroCoStub> {
  const delayMs = options.delayMs ?? 300;
  const requests: RecordedRequest[] = [];
  const payments = new Map<string, Payment>();
  let mode: StubMode = 'ACCEPT';
  let receipts = 0;
  let inFlight = 0;

  const server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    inFlight += 1;
    // The behavior is decided when the request arrives, not when it is answered.
    const behavior = mode;

    try {
      const body = parseJson(await readBody(req));
      requests.push({
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body,
      });

      if (behavior === 'NO_ANSWER') {
        await sleep(delayMs);
      }

      if (behavior === 'DROP_CONNECTION') {
        req.socket.destroy();
        return;
      }

      if (behavior === 'SERVER_ERROR') {
        send(res, 500, { error: 'INTERNAL_ERROR' });
        return;
      }

      if (behavior === 'GARBAGE_BODY') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('<html>this is not json</html>');
        return;
      }

      if (behavior === 'REDIRECT') {
        res.writeHead(307, { location: 'http://127.0.0.1:1/elsewhere' });
        res.end();
        return;
      }

      route(req, res, body, behavior);
    } finally {
      inFlight -= 1;
    }
  }

  function route(
    req: IncomingMessage,
    res: ServerResponse,
    body: unknown,
    behavior: StubMode,
  ): void {
    const requestUrl = new URL(req.url ?? '/', 'http://stub');
    const path = requestUrl.pathname;
    const payment = /^\/v1\/payments\/([^/]+)$/.exec(path);

    if (req.method === 'GET' && path === '/v1/bills' && requestUrl.searchParams.has('meter')) {
      const meterNumber = requestUrl.searchParams.get('meter') ?? '';
      const cents = BILLS.get(meterNumber);

      if (cents === undefined) {
        send(res, 404, { errorCode: 'METER_NOT_FOUND', message: `No meter ${meterNumber}` });
        return;
      }

      send(res, 200, {
        meterNumber,
        customerName: 'Test Customer',
        billId: `EB-${meterNumber}`,
        amountDue: formatCents(cents),
        currency: 'EGP',
        dueDate: '2026-12-31',
      });
      return;
    }

    if (req.method === 'POST' && path === '/v1/payments') {
      if (behavior === 'BAD_REQUEST') {
        send(res, 400, { error: 'INVALID_REQUEST', details: ['simulated'] });
        return;
      }

      const input = parsePaymentInput(body);
      if (input === undefined) {
        send(res, 400, { error: 'INVALID_REQUEST', details: ['bad body'] });
        return;
      }

      const record = receive(input, behavior);
      const status = record.status === 'PAID' ? 200 : record.errorCode === 'METER_NOT_FOUND' ? 404 : 422;
      send(res, status, paymentBody(record));
      return;
    }

    if (req.method === 'GET' && payment?.[1] !== undefined) {
      const record = payments.get(decodeURIComponent(payment[1]));

      if (record === undefined) {
        send(res, 404, { errorCode: 'PAYMENT_NOT_FOUND', message: 'No such payment' });
        return;
      }

      send(res, 200, paymentBody(record));
      return;
    }

    send(res, 404, { error: 'not_found' });
  }

  /** A reference seen before returns the first outcome: nothing is paid twice. */
  function receive(
    input: { reference: string; meterNumber: string; cents: number },
    behavior: StubMode,
  ): Payment {
    const existing = payments.get(input.reference);
    if (existing !== undefined) {
      return existing;
    }

    const due = BILLS.get(input.meterNumber);
    let record: Payment;

    if (behavior === 'REFUSE') {
      record = { ...input, status: 'REFUSED', errorCode: 'SIMULATED_REFUSAL', message: 'Refused on purpose' };
    } else if (due === undefined) {
      record = { ...input, status: 'REFUSED', errorCode: 'METER_NOT_FOUND', message: 'No such meter' };
    } else if (input.cents > due) {
      record = { ...input, status: 'REFUSED', errorCode: 'AMOUNT_MISMATCH', message: 'Too much' };
    } else {
      receipts += 1;
      record = { ...input, status: 'PAID', electroRef: `EC-${String(receipts).padStart(6, '0')}` };
    }

    payments.set(input.reference, record);
    return record;
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    get mode(): StubMode {
      return mode;
    },
    set mode(value: StubMode) {
      mode = value;
    },
    async waitForIdle(): Promise<void> {
      while (inFlight > 0) {
        await sleep(10);
      }
    },
    close(): Promise<void> {
      return new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}

/** A port nothing listens on, to simulate a biller that refuses connections. */
export async function findClosedPort(): Promise<number> {
  const server = createServer();

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });

  return port;
}

// ---- Helpers ----

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}

function parseJson(text: string): unknown {
  try {
    return text.length === 0 ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function parsePaymentInput(
  body: unknown,
): { reference: string; meterNumber: string; cents: number } | undefined {
  if (typeof body !== 'object' || body === null) return undefined;

  const { reference, meterNumber, amount } = body as Record<string, unknown>;
  if (typeof reference !== 'string' || reference.length === 0) return undefined;
  if (typeof meterNumber !== 'string' || meterNumber.length === 0) return undefined;
  if (typeof amount !== 'string') return undefined;

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (match?.[1] === undefined) return undefined;

  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return cents > 0 ? { reference, meterNumber, cents } : undefined;
}

function formatCents(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function paymentBody(record: Payment): Record<string, string> {
  return record.status === 'PAID'
    ? {
        status: 'PAID',
        reference: record.reference,
        electroRef: record.electroRef,
        amount: formatCents(record.cents),
      }
    : {
        status: 'REFUSED',
        reference: record.reference,
        errorCode: record.errorCode,
        message: record.message,
      };
}
