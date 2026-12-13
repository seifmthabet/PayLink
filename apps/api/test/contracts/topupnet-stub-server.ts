import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

export type TopUpNetStubMode = 'ACCEPT' | 'REFUSE' | 'NO_ANSWER';

export interface TopUpNetStubRequest {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

export interface TopUpNetStub {
  readonly baseUrl: string;
  mode: TopUpNetStubMode;
  delayMs: number;
  readonly requests: TopUpNetStubRequest[];
  close(): Promise<void>;
}

interface StoredTopUp {
  readonly reference: string;
  readonly topup_id: string;
  readonly status: 'SUCCESS' | 'FAILED';
  readonly amount: string;
  readonly code?: string;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function startTopUpNetStub(
  options: { delayMs?: number } = {},
): Promise<TopUpNetStub> {
  const requests: TopUpNetStubRequest[] = [];
  const payments = new Map<string, StoredTopUp>();
  let mode: TopUpNetStubMode = 'ACCEPT';
  let delayMs = options.delayMs ?? 250;
  let topupSequence = 0;

  const server = createServer((req, res) => {
    void handle(req, res);
  });

  async function handle(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const body = await readBody(req);
    const parsedBody = parseJson(body);
    requests.push({
      method: req.method ?? '',
      path: req.url ?? '',
      body: parsedBody,
    });
    const behavior = mode;
    if (behavior === 'NO_ANSWER') await sleep(delayMs);

    if (req.method === 'POST' && req.url === '/v1/topups') {
      if (!isRecord(parsedBody)) {
        send(res, 400, { code: 'INVALID_REQUEST' });
        return;
      }

      const {
        reference,
        msisdn,
        amount,
        callback_url: callbackUrl,
      } = parsedBody;
      if (typeof reference !== 'string' || typeof msisdn !== 'string') {
        send(res, 400, { code: 'INVALID_REQUEST' });
        return;
      }
      if (!/^01[0125]\d{8}$/.test(msisdn)) {
        send(res, 422, {
          code: 'INVALID_MSISDN',
          message: 'msisdn is not a valid Egyptian mobile number',
        });
        return;
      }
      if (
        typeof amount !== 'string' ||
        !/^\d+(?:\.\d{1,2})?$/.test(amount) ||
        Number(amount) < 5 ||
        Number(amount) > 1000
      ) {
        send(res, 422, { code: 'INVALID_AMOUNT' });
        return;
      }
      if (typeof callbackUrl !== 'string') {
        send(res, 422, { code: 'INVALID_CALLBACK_URL' });
        return;
      }

      const previous = payments.get(reference);
      if (previous) {
        if (previous.amount !== amount) {
          send(res, 409, { code: 'REFERENCE_CONFLICT' });
          return;
        }
        if (previous.status === 'FAILED') {
          send(res, 422, {
            code: previous.code ?? 'OPERATOR_REJECTED',
            message: 'TopUpNet refused the top-up',
          });
          return;
        }
        send(res, 202, {
          status: 'ACCEPTED',
          reference,
          topup_id: previous.topup_id,
        });
        return;
      }

      const payment: StoredTopUp = {
        reference,
        topup_id: `TN-${String(++topupSequence).padStart(6, '0')}`,
        status: behavior === 'REFUSE' ? 'FAILED' : 'SUCCESS',
        amount,
        ...(behavior === 'REFUSE' ? { code: 'OPERATOR_REJECTED' } : {}),
      };
      payments.set(reference, payment);
      if (behavior === 'REFUSE') {
        send(res, 422, {
          code: 'OPERATOR_REJECTED',
          message: 'TopUpNet refused the top-up',
        });
        return;
      }
      send(res, 202, {
        status: 'ACCEPTED',
        reference,
        topup_id: payment.topup_id,
      });
      return;
    }

    const match = /^\/v1\/topups\/([^/]+)$/.exec(req.url ?? '');
    if (req.method === 'GET' && match) {
      const reference = decodeURIComponent(match[1] ?? '');
      const payment = payments.get(reference);
      if (!payment) {
        send(res, 404, { code: 'TOPUP_NOT_FOUND' });
        return;
      }
      send(res, 200, {
        reference,
        topup_id: payment.topup_id,
        state: payment.status,
        failure_code: payment.code,
        amount: payment.amount,
        updated_at: '2026-12-12T10:00:00.000Z',
      });
      return;
    }
    send(res, 404, { code: 'NOT_FOUND' });
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    get mode(): TopUpNetStubMode {
      return mode;
    },
    set mode(value: TopUpNetStubMode) {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.once('error', reject);
  });
}
