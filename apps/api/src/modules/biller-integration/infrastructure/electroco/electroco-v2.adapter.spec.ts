import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { Money } from '@repo/shared-kernel';
import type { BillerPaymentRequest } from '../../application/biller-adapter.types.js';
import { ElectroCoV1Adapter } from './electroco-v1.adapter.js';

const KEY_ID = 'paylink-test';
const SECRET = 'test-secret-electroco-v2';
const CONFIG = {
  baseUrl: '',
  timeoutMs: 200,
  apiVersion: 'v2' as const,
  keyId: KEY_ID,
  signingSecret: SECRET,
};

interface ReceivedRequest {
  readonly method: string;
  readonly target: string;
  readonly body: unknown;
  readonly signatureValid: boolean;
  readonly nonce: string | undefined;
}

describe('ElectroCo v2 protocol selection', () => {
  let adapter: ElectroCoV1Adapter;
  let server: ReturnType<typeof createServer>;
  let baseUrl: string;
  let requests: ReceivedRequest[];
  let payments: Map<string, Record<string, unknown>>;
  let counter = 0;

  const paymentRequest = (
    overrides: Partial<BillerPaymentRequest> = {},
  ): BillerPaymentRequest => {
    counter += 1;
    return {
      reference: `PL-ELECTRO-V2-${counter}`,
      inputs: { meterNumber: '10000001' },
      amount: new Money('350.00', 'EGP'),
      ...overrides,
    };
  };

  beforeEach(async () => {
    requests = [];
    payments = new Map();
    server = createServer((request, response) => {
      void handle(request, response);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
    adapter = new ElectroCoV1Adapter({ ...CONFIG, baseUrl });
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  });

  it('signs inquiry, payment and status requests, converting piasters only at the adapter boundary', async () => {
    const inquiry = await adapter.inquire({
      inputs: { meterNumber: '10000001' },
    });
    expect(inquiry).toMatchObject({
      status: 'FOUND',
      amountDue: new Money('350.00', 'EGP'),
      billRef: 'EB-10000001-202612',
      customerName: 'Test Customer',
      dueDate: '2026-12-31',
    });

    const payment = paymentRequest({ amount: new Money('350.05', 'EGP') });
    expect(await adapter.pay(payment)).toEqual({
      status: 'PAID',
      billerReference: 'EC-000001',
    });
    expect(await adapter.queryStatus(payment.reference)).toEqual({
      status: 'PAID',
      billerReference: 'EC-000001',
    });

    expect(requests.map(({ method, target }) => [method, target])).toEqual([
      ['GET', '/v2/bills?meter_no=10000001'],
      ['POST', '/v2/payments'],
      ['GET', `/v2/payments/${payment.reference}`],
    ]);
    expect(requests[1]?.body).toEqual({
      payment_ref: payment.reference,
      meter_no: '10000001',
      amount_piasters: 35005,
    });
    expect(requests.every((request) => request.signatureValid)).toBe(true);
    expect(new Set(requests.map((request) => request.nonce)).size).toBe(3);
  });

  it('maps v2 error envelopes to canonical results without leaking provider text', async () => {
    const missing = await adapter.inquire({
      inputs: { meterNumber: '99999999' },
    });
    expect(missing).toEqual({ status: 'NOT_FOUND' });

    const refused = await adapter.pay(
      paymentRequest({
        inputs: { meterNumber: '99999999' },
        reference: 'PL-ELECTRO-V2-MISSING',
      }),
    );
    expect(refused).toMatchObject({
      status: 'REFUSED',
      reasonCode: 'INVALID_ACCOUNT',
      message: 'ElectroCo does not recognise this meter number',
    });
    expect(JSON.stringify(refused)).not.toMatch(
      /METER_NOT_FOUND|No such meter/,
    );
    expect(await adapter.queryStatus('PL-UNKNOWN')).toEqual({
      status: 'NOT_FOUND',
    });
  });

  it('rejects invalid money before sending it to the v2 endpoint', async () => {
    await expect(
      adapter.pay(paymentRequest({ amount: new Money('-0.01', 'EGP') })),
    ).rejects.toMatchObject({ code: 'BILLER_AMOUNT_INVALID' });
    await expect(
      adapter.pay(paymentRequest({ amount: new Money('10.005', 'EGP') })),
    ).rejects.toMatchObject({ code: 'BILLER_AMOUNT_PRECISION' });
    expect(requests).toHaveLength(0);
  });

  async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const bodyText = await readBody(request);
    const target = request.url ?? '/';
    const timestamp = request.headers['x-timestamp'];
    const nonce = request.headers['x-nonce'];
    const keyId = request.headers['x-key-id'];
    const signature = request.headers['x-signature'];
    const canonical = [
      request.method ?? '',
      target,
      timestamp ?? '',
      nonce ?? '',
      createHash('sha256').update(bodyText).digest('hex'),
    ].join('\n');
    const expected = createHmac('sha256', SECRET).update(canonical).digest();
    const received =
      typeof signature === 'string' && /^[a-f0-9]{64}$/.test(signature)
        ? Buffer.from(signature, 'hex')
        : Buffer.alloc(0);
    const signatureValid =
      keyId === KEY_ID &&
      typeof timestamp === 'string' &&
      /^\d+$/.test(timestamp) &&
      typeof nonce === 'string' &&
      nonce.length > 0 &&
      received.length === expected.length &&
      timingSafeEqual(received, expected);
    const body = parseJson(bodyText);
    requests.push({
      method: request.method ?? '',
      target,
      body,
      signatureValid,
      nonce: typeof nonce === 'string' ? nonce : undefined,
    });

    if (!signatureValid) {
      send(response, 401, { error: { code: 'SIGNATURE_INVALID' } });
      return;
    }

    if (request.method === 'GET' && target.startsWith('/v2/bills?')) {
      const meterNumber = new URL(target, 'http://stub').searchParams.get(
        'meter_no',
      );
      if (meterNumber !== '10000001') {
        send(response, 404, { error: { code: 'METER_NOT_FOUND' } });
        return;
      }
      send(response, 200, {
        meter_no: meterNumber,
        customer_name: 'Test Customer',
        amount_due_piasters: 35000,
        currency: 'EGP',
        due_date: '2026-12-31',
        bill_id: 'EB-10000001-202612',
      });
      return;
    }

    if (request.method === 'POST' && target === '/v2/payments') {
      if (!isRecord(body)) {
        send(response, 400, { error: { code: 'INVALID_REQUEST' } });
        return;
      }
      if (body.meter_no !== '10000001') {
        send(response, 404, { error: { code: 'METER_NOT_FOUND' } });
        return;
      }
      const payment = {
        status: 'PAID',
        payment_ref: String(body.payment_ref),
        electro_ref: 'EC-000001',
        meter_no: body.meter_no,
        amount_piasters: body.amount_piasters,
        paid_at: '2026-12-12T10:00:00.000Z',
      };
      payments.set(String(body.payment_ref), payment);
      send(response, 200, payment);
      return;
    }

    const statusPath = /^\/v2\/payments\/([^/]+)$/.exec(target);
    if (request.method === 'GET' && statusPath) {
      const payment = payments.get(decodeURIComponent(statusPath[1] ?? ''));
      if (payment === undefined) {
        send(response, 404, { error: { code: 'PAYMENT_NOT_FOUND' } });
      } else {
        send(response, 200, payment);
      }
      return;
    }
    send(response, 404, { error: { code: 'NOT_FOUND' } });
  }
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.once('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.once('error', reject);
  });
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}
