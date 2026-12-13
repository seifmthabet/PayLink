import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockBillers, type MockBillersInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';

let instance: MockBillersInstance;
let callbackServer: Server;
let callbackPort: number;
type DeliveredCallback = { body: string; signature: string };
let receivedCallbacks: DeliveredCallback[] = [];
let resolveCallback: ((result: DeliveredCallback) => void) | undefined;
let resolveTwoCallbacks:
  ((results: readonly DeliveredCallback[]) => void) | undefined;

function url(listener: string, path: string): string {
  return `http://127.0.0.1:${instance.ports[listener]}${path}`;
}

async function postJson(
  listener: string,
  path: string,
  body: unknown,
): Promise<Response> {
  return fetch(url(listener, path), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function aquaRequest(name: string, fields: Record<string, string>): string {
  const body = Object.entries(fields)
    .map(([key, value]) => `<${key}>${value}</${key}>`)
    .join('');
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${name} xmlns="urn:aquaco:billing:v1">${body}</${name}></soap:Body></soap:Envelope>`;
}

beforeAll(async () => {
  callbackServer = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const callback = {
        body: Buffer.concat(chunks).toString('utf8'),
        signature: String(req.headers['x-topupnet-signature'] ?? ''),
      };
      receivedCallbacks.push(callback);
      resolveCallback?.(callback);
      if (receivedCallbacks.length === 2) {
        resolveTwoCallbacks?.([...receivedCallbacks]);
      }
      res.writeHead(200).end();
    });
  });
  await new Promise<void>((resolve) =>
    callbackServer.listen(0, '127.0.0.1', resolve),
  );
  callbackPort = (callbackServer.address() as AddressInfo).port;

  instance = await createMockBillers(
    loadConfig({
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: 'off',
      BIND_HOST: '127.0.0.1',
      DB_PATH: ':memory:',
      DELAY_SCALE: '0',
      ELECTROCO_DELAY_MS: '0',
      AQUACO_MIN_DELAY_MS: '0',
      AQUACO_MAX_DELAY_MS: '0',
      TOPUPNET_CALLBACK_DELAY_MS: '0',
      TOPUPNET_CALLBACK_RETRIES_MS: '20,40',
      REQUEST_LOG: 'off',
    }),
  );
});

afterAll(async () => {
  await instance.close();
  await new Promise<void>((resolve, reject) =>
    callbackServer.close((error) =>
      error === undefined ? resolve() : reject(error),
    ),
  );
});

beforeEach(async () => {
  receivedCallbacks = [];
  resolveCallback = undefined;
  resolveTwoCallbacks = undefined;
  await postJson('control', '/__control/reset', { scope: 'all' });
});

describe('AquaCo and TopUpNet contracts', () => {
  it('serves AquaCo SOAP inquiry and payment responses', async () => {
    const inquiry = await fetch(url('aquaco', '/ws'), {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: aquaRequest('GetBillRequest', {
        AccountNumber: 'WA-100245',
      }),
    });
    expect(inquiry.status).toBe(200);
    expect(await inquiry.text()).toContain('<ResultCode>0</ResultCode>');

    const payment = await fetch(url('aquaco', '/ws'), {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: aquaRequest('PayBillRequest', {
        Reference: 'PL-AQUA-STACKED',
        AccountNumber: 'WA-100245',
        Amount: '50.00',
      }),
    });
    expect(payment.status).toBe(200);
    expect(await payment.text()).toContain('<ResultCode>0</ResultCode>');
  });

  it('delivers and signs a successful TopUpNet callback', async () => {
    const deliveredPromise = new Promise<{
      body: string;
      signature: string;
    }>((resolve) => {
      resolveCallback = resolve;
    });
    const reference = 'PL-TOPUP-STACKED';
    const response = await postJson('topupnet', '/v1/topups', {
      reference,
      msisdn: '01000000001',
      amount: '10.00',
      callback_url: `http://127.0.0.1:${callbackPort}/callback`,
    });
    expect(response.status).toBe(202);

    let timeout: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error('callback timed out')), 3000);
    });
    const delivered = await Promise.race([deliveredPromise, timeoutPromise]);
    if (timeout !== undefined) clearTimeout(timeout);
    expect(JSON.parse(delivered.body)).toMatchObject({
      event: 'topup.completed',
      reference,
      status: 'SUCCESS',
    });
    const expected = createHmac('sha256', 'test-secret-topupnet-callback')
      .update(delivered.body)
      .digest('hex');
    expect(delivered.signature).toBe(`sha256=${expected}`);
    resolveCallback = undefined;

    const status = await fetch(url('topupnet', `/v1/topups/${reference}`));
    expect((await status.json()).state).toBe('SUCCESS');
  });

  it('delivers and signs two successful callbacks when requested', async () => {
    const deliveredPromise = new Promise<readonly DeliveredCallback[]>(
      (resolve) => {
        resolveTwoCallbacks = resolve;
      },
    );
    const reference = 'PL-TOPUP-DUPLICATE';
    const behavior = await postJson('control', '/__control/behaviors', {
      biller: 'TOPUPNET',
      operation: 'pay',
      reference,
      callback_status: 'SUCCESS',
      callback_count: 2,
      callback_delay_ms: 0,
    });
    expect(behavior.status).toBe(201);

    const response = await postJson('topupnet', '/v1/topups', {
      reference,
      msisdn: '01000000001',
      amount: '10.00',
      callback_url: `http://127.0.0.1:${callbackPort}/callback`,
    });
    expect(response.status).toBe(202);

    let timeout: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeout = setTimeout(
        () => reject(new Error('duplicate callbacks timed out')),
        3000,
      );
    });
    const delivered = await Promise.race([deliveredPromise, timeoutPromise]);
    if (timeout !== undefined) clearTimeout(timeout);
    resolveTwoCallbacks = undefined;

    expect(delivered).toHaveLength(2);
    expect(delivered[0]?.body).toBe(delivered[1]?.body);
    for (const callback of delivered) {
      expect(JSON.parse(callback.body)).toMatchObject({
        event: 'topup.completed',
        reference,
        status: 'SUCCESS',
      });
      const expected = createHmac('sha256', 'test-secret-topupnet-callback')
        .update(callback.body)
        .digest('hex');
      expect(callback.signature).toBe(`sha256=${expected}`);
    }
  });
});
