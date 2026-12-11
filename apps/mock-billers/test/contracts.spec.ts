import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMockBillers, type MockBillersInstance } from '../src/app.js';
import { loadConfig } from '../src/config.js';

let instance: MockBillersInstance;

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

async function reset(): Promise<void> {
  await postJson('control', '/__control/reset', { scope: 'all' });
}

function aquaRequest(name: string, fields: Record<string, string>): string {
  const body = Object.entries(fields)
    .map(([key, value]) => `<${key}>${value}</${key}>`)
    .join('');
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${name} xmlns="urn:aquaco:billing:v1">${body}</${name}></soap:Body></soap:Envelope>`;
}

async function postAqua(xml: string): Promise<Response> {
  return fetch(url('aquaco', '/ws'), {
    method: 'POST',
    headers: { 'content-type': 'text/xml' },
    body: xml,
  });
}

function electroV2Headers(
  method: string,
  path: string,
  body = '',
  options: { keyId?: string; timestamp?: string; nonce?: string } = {},
): Record<string, string> {
  const keyId = options.keyId ?? 'paylink-test';
  const timestamp = options.timestamp ?? `${Math.floor(Date.now() / 1000)}`;
  const nonce = options.nonce ?? `test-${randomUUID()}`;
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const canonical = [method, path, timestamp, nonce, bodyHash].join('\n');
  const signature = createHmac('sha256', 'test-secret-electroco-v2')
    .update(canonical)
    .digest('hex');
  return {
    'X-Key-Id': keyId,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': signature,
  };
}

beforeAll(async () => {
  instance = await createMockBillers(
    loadConfig({
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: '0',
      BIND_HOST: '127.0.0.1',
      DB_PATH: ':memory:',
      DELAY_SCALE: '0',
      ELECTROCO_DELAY_MS: '0',
      AQUACO_MIN_DELAY_MS: '0',
      AQUACO_MAX_DELAY_MS: '0',
      TOPUPNET_CALLBACK_DELAY_MS: '0',
      NETCO_RESULT_DELAY_MS: '0',
      REQUEST_LOG: 'off',
    }),
  );
});

afterAll(async () => {
  await instance.close();
});

beforeEach(reset);

describe('mock biller contracts', () => {
  it('starts each required listener and serves health checks', async () => {
    for (const listener of ['electroco', 'aquaco', 'topupnet', 'netco']) {
      const response = await fetch(url(listener, '/health'));
      expect(response.status).toBe(200);
      expect(response.headers.get('x-mock-biller')).toBe(
        listener.toUpperCase(),
      );
    }
  });

  it('covers ElectroCo inquiry, payment refusal, status, and settlement errors', async () => {
    const bill = await fetch(url('electroco', '/v1/bills?meter=10000001'));
    expect(bill.status).toBe(200);
    expect((await bill.json()).amountDue).toBe('350.00');

    const missingMeter = await fetch(
      url('electroco', '/v1/bills?meter=99999999'),
    );
    expect(missingMeter.status).toBe(404);
    expect((await missingMeter.json()).errorCode).toBe('METER_NOT_FOUND');
    const invalidInquiry = await fetch(url('electroco', '/v1/bills'));
    expect(invalidInquiry.status).toBe(400);
    expect((await invalidInquiry.json()).errorCode).toBe('INVALID_REQUEST');

    const cases = [
      {
        meterNumber: '10000001',
        amount: '1.00',
        code: 'AMOUNT_MISMATCH',
        status: 422,
      },
      {
        meterNumber: '99999999',
        amount: '350.00',
        code: 'METER_NOT_FOUND',
        status: 404,
      },
      {
        meterNumber: '10000099',
        amount: '100.00',
        code: 'ACCOUNT_SUSPENDED',
        status: 422,
      },
      {
        meterNumber: '10000003',
        amount: '1.00',
        code: 'BILL_ALREADY_PAID',
        status: 422,
      },
    ];
    for (const [index, item] of cases.entries()) {
      const response = await postJson('electroco', '/v1/payments', {
        reference: `PL-ELECTRO-ERROR-${index}`,
        meterNumber: item.meterNumber,
        amount: item.amount,
      });
      expect(response.status).toBe(item.status);
      expect((await response.json()).errorCode).toBe(item.code);
    }

    const invalidPayment = await postJson('electroco', '/v1/payments', {
      reference: '',
    });
    expect(invalidPayment.status).toBe(400);
    expect((await invalidPayment.json()).errorCode).toBe('INVALID_REQUEST');
    const missingStatus = await fetch(
      url('electroco', '/v1/payments/unknown-reference'),
    );
    expect(missingStatus.status).toBe(404);
    expect((await missingStatus.json()).errorCode).toBe('PAYMENT_NOT_FOUND');
    const invalidSettlement = await fetch(
      url('electroco', '/v1/settlements?date=not-a-date'),
    );
    expect(invalidSettlement.status).toBe(400);
    expect((await invalidSettlement.json()).errorCode).toBe('INVALID_DATE');
  });

  it('rejects malformed, unknown-key, stale, and invalid ElectroCo v2 signatures', async () => {
    const missing = await fetch(
      url('electroco', '/v2/bills?meter_no=10000001'),
    );
    expect(missing.status).toBe(401);
    expect((await missing.json()).error.code).toBe('SIGNATURE_MISSING');

    const path = '/v2/bills?meter_no=10000001';
    const unknownKey = await fetch(url('electroco', path), {
      headers: electroV2Headers('GET', path, '', { keyId: 'not-configured' }),
    });
    expect(unknownKey.status).toBe(401);
    expect((await unknownKey.json()).error.code).toBe('KEY_UNKNOWN');

    const stale = await fetch(url('electroco', path), {
      headers: electroV2Headers('GET', path, '', { timestamp: '1' }),
    });
    expect(stale.status).toBe(401);
    expect((await stale.json()).error.code).toBe('TIMESTAMP_SKEW');

    const invalid = await fetch(url('electroco', path), {
      headers: {
        ...electroV2Headers('GET', path),
        'X-Signature': 'not-a-signature',
      },
    });
    expect(invalid.status).toBe(401);
    expect((await invalid.json()).error.code).toBe('SIGNATURE_INVALID');
  });

  it('serves signed ElectroCo v2 inquiries, status, and settlements', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const inquiryPath = '/v2/bills?meter_no=10000001';
    const inquiry = await fetch(url('electroco', inquiryPath), {
      headers: electroV2Headers('GET', inquiryPath, '', {
        timestamp: '1796119200',
      }),
    });
    expect(inquiry.status).toBe(200);
    expect((await inquiry.json()).amount_due_piasters).toBe(35000);

    const paymentRef = 'PL-ELECTRO-V2-STATUS';
    const paymentBody = JSON.stringify({
      payment_ref: paymentRef,
      meter_no: '10000001',
      amount_piasters: 35000,
    });
    const paymentPath = '/v2/payments';
    const payment = await fetch(url('electroco', paymentPath), {
      method: 'POST',
      headers: {
        ...electroV2Headers('POST', paymentPath, paymentBody, {
          timestamp: '1796119200',
        }),
        'content-type': 'application/json',
      },
      body: paymentBody,
    });
    expect(payment.status).toBe(200);

    const statusPath = `/v2/payments/${paymentRef}`;
    const status = await fetch(url('electroco', statusPath), {
      headers: electroV2Headers('GET', statusPath, '', {
        timestamp: '1796119200',
      }),
    });
    expect(status.status).toBe(200);
    expect((await status.json()).status).toBe('PAID');

    const settlementPath = '/v2/settlements?date=2026-12-01';
    const settlement = await fetch(url('electroco', settlementPath), {
      headers: electroV2Headers('GET', settlementPath, '', {
        timestamp: '1796119200',
      }),
    });
    expect(settlement.status).toBe(200);
    expect(await settlement.text()).toContain(paymentRef);
  });

  it('covers AquaCo inquiry, payment, status, malformed XML, and settlement outcomes', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const inquiry = await postAqua(
      aquaRequest('GetBillRequest', { AccountNumber: 'WA-100245' }),
    );
    expect(inquiry.status).toBe(200);
    expect(await inquiry.text()).toContain('<ResultCode>0</ResultCode>');

    const unknownAccount = await postAqua(
      aquaRequest('GetBillRequest', { AccountNumber: 'WA-999999' }),
    );
    expect(await unknownAccount.text()).toContain(
      '<ResultCode>AQ-101</ResultCode>',
    );

    const pay = async (reference: string, account: string, amount: string) =>
      postAqua(
        aquaRequest('PayBillRequest', {
          Reference: reference,
          AccountNumber: account,
          Amount: amount,
        }),
      );
    const success = await pay('PL-AQUA-SUCCESS', 'WA-100245', '50.00');
    expect((await success.text()).toString()).toContain(
      '<ResultCode>0</ResultCode>',
    );
    const amountTooHigh = await pay('PL-AQUA-TOO-HIGH', 'WA-100246', '100.00');
    expect(await amountTooHigh.text()).toContain(
      '<ResultCode>AQ-102</ResultCode>',
    );
    const paid = await pay('PL-AQUA-PAID', 'WA-100247', '1.00');
    expect(await paid.text()).toContain('<ResultCode>AQ-103</ResultCode>');
    const suspended = await pay('PL-AQUA-SUSPENDED', 'WA-100250', '1.00');
    expect(await suspended.text()).toContain('<ResultCode>AQ-106</ResultCode>');
    const missing = await pay('PL-AQUA-MISSING', 'WA-999999', '1.00');
    expect(await missing.text()).toContain('<ResultCode>AQ-101</ResultCode>');
    const invalidAmount = await pay('PL-AQUA-INVALID', 'WA-100245', 'nope');
    expect(await invalidAmount.text()).toContain(
      '<ResultCode>AQ-105</ResultCode>',
    );

    const conflictFirst = await pay('PL-AQUA-CONFLICT', 'WA-100246', '1.00');
    expect(await conflictFirst.text()).toContain('<ResultCode>0</ResultCode>');
    const conflict = await pay('PL-AQUA-CONFLICT', 'WA-100246', '2.00');
    expect(await conflict.text()).toContain('<ResultCode>AQ-104</ResultCode>');
    const missingStatus = await postAqua(
      aquaRequest('GetPaymentStatusRequest', {
        Reference: 'PL-AQUA-UNKNOWN',
      }),
    );
    expect(await missingStatus.text()).toContain(
      '<ResultCode>AQ-110</ResultCode>',
    );

    const malformed = await postAqua('<not-xml');
    expect(malformed.status).toBe(500);
    expect(await malformed.text()).toContain('<ErrorCode>AQ-105</ErrorCode>');
    const invalidSettlement = await fetch(
      url('aquaco', '/settlements?date=2026-99-99'),
    );
    expect(invalidSettlement.status).toBe(400);
    expect((await invalidSettlement.json()).errorCode).toBe('INVALID_DATE');
    const settlement = await fetch(
      url('aquaco', '/settlements?date=2026-12-01'),
    );
    expect(settlement.status).toBe(200);
    expect(await settlement.text()).toContain('PL-AQUA-SUCCESS');
  });

  it('returns AquaCo after-mode failures instead of leaving SOAP calls pending', async () => {
    const behavior = await postJson('control', '/__control/behaviors', {
      biller: 'AQUACO',
      operation: 'pay',
      delay_mode: 'after',
      http_status: 503,
      remaining: 1,
    });
    expect(behavior.status).toBe(201);
    const response = await postAqua(
      aquaRequest('PayBillRequest', {
        Reference: 'PL-AQUA-AFTER-FAILURE',
        AccountNumber: 'WA-100245',
        Amount: '1.00',
      }),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toContain('<ErrorCode>AQ-201</ErrorCode>');
    expect(
      (
        instance.db
          .prepare(
            "SELECT COUNT(*) AS n FROM payments WHERE reference = 'PL-AQUA-AFTER-FAILURE'",
          )
          .get() as { n: number }
      ).n,
    ).toBe(1);
  });

  it('validates TopUpNet request fields and reports status and settlement errors', async () => {
    const cases = [
      {
        body: {
          reference: 'PL-TOPUP-1',
          msisdn: 'invalid',
          amount: '10.00',
          callback_url: 'https://example.test/cb',
        },
        code: 'INVALID_MSISDN',
      },
      {
        body: {
          reference: 'PL-TOPUP-2',
          msisdn: '01000000001',
          amount: '1.00',
          callback_url: 'https://example.test/cb',
        },
        code: 'INVALID_AMOUNT',
      },
      {
        body: {
          reference: 'PL-TOPUP-3',
          msisdn: '01000000001',
          amount: '10.00',
          callback_url: 'file:///callback',
        },
        code: 'INVALID_CALLBACK_URL',
      },
    ];
    for (const item of cases) {
      const response = await postJson('topupnet', '/v1/topups', item.body);
      expect(response.status).toBe(422);
      expect((await response.json()).code).toBe(item.code);
    }

    const invalidReference = await postJson('topupnet', '/v1/topups', {
      msisdn: '01000000001',
      amount: '10.00',
      callback_url: 'https://example.test/cb',
    });
    expect(invalidReference.status).toBe(400);
    expect((await invalidReference.json()).code).toBe('INVALID_REQUEST');

    const accepted = await postJson('topupnet', '/v1/topups', {
      reference: 'PL-TOPUP-CONFLICT',
      msisdn: '01000000003',
      amount: '10.00',
      callback_url: 'https://example.test/cb',
    });
    expect(accepted.status).toBe(202);
    const conflict = await postJson('topupnet', '/v1/topups', {
      reference: 'PL-TOPUP-CONFLICT',
      msisdn: '01000000003',
      amount: '11.00',
      callback_url: 'https://example.test/cb',
    });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe('REFERENCE_CONFLICT');
    const unknown = await fetch(url('topupnet', '/v1/topups/unknown'));
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).code).toBe('TOPUP_NOT_FOUND');
    const invalidSettlement = await fetch(
      url('topupnet', '/v1/settlements?date=invalid'),
    );
    expect(invalidSettlement.status).toBe(400);
    expect((await invalidSettlement.json()).code).toBe('INVALID_DATE');
    const settlement = await fetch(
      url('topupnet', '/v1/settlements?date=2026-12-01'),
    );
    expect(settlement.status).toBe(200);
    expect(await settlement.text()).toContain('reference,biller_reference');
  });

  it('covers NetCo batch validation, processing, unsupported inquiry, and settlement errors', async () => {
    const inquiry = await fetch(url('netco', '/v1/bills?account=NC-5001'));
    expect(inquiry.status).toBe(501);
    expect((await inquiry.json()).error).toBe('INQUIRY_NOT_SUPPORTED');

    const contentType = await postJson('netco', '/v1/batches', {});
    expect(contentType.status).toBe(400);
    expect((await contentType.json()).error).toBe('INVALID_CONTENT_TYPE');
    const malformed = await fetch(url('netco', '/v1/batches'), {
      method: 'POST',
      headers: { 'content-type': 'text/csv' },
      body: 'wrong,header\n',
    });
    expect(malformed.status).toBe(400);
    expect((await malformed.json()).error).toBe('INVALID_BATCH');

    const process = await postJson('control', '/__control/netco/process', {});
    expect(process.status).toBe(200);
    const missingResult = await fetch(
      url('netco', '/v1/batches/unknown/result'),
    );
    expect(missingResult.status).toBe(404);
    expect((await missingResult.json()).error).toBe('BATCH_NOT_FOUND');
    const invalidSettlement = await fetch(
      url('netco', '/v1/settlements?date=not-a-date'),
    );
    expect(invalidSettlement.status).toBe(400);
    expect((await invalidSettlement.json()).error).toBe('INVALID_DATE');
  });

  it('validates control API operations and accepts a configured control token', async () => {
    const controlHealth = await fetch(url('control', '/__control/health'));
    expect(controlHealth.status).toBe(200);
    expect((await controlHealth.json()).status).toBe('ok');
    const invalidBehavior = await postJson('control', '/__control/behaviors', {
      biller: 'UNKNOWN',
    });
    expect(invalidBehavior.status).toBe(400);
    for (const httpStatus of ['503', 399, 503.5]) {
      const invalidStatus = await postJson('control', '/__control/behaviors', {
        biller: 'ELECTROCO',
        http_status: httpStatus,
      });
      expect(invalidStatus.status).toBe(400);
    }
    const invalidBlockDuration = await postJson(
      'control',
      '/__control/behaviors',
      {
        biller: 'ELECTROCO',
        block_event_loop_ms: 10_001,
      },
    );
    expect(invalidBlockDuration.status).toBe(400);
    const behavior = await postJson('control', '/__control/behaviors', {
      biller: 'ELECTROCO',
      operation: 'inquiry',
      account_ref: '10000999',
      remaining: 1,
    });
    expect(behavior.status).toBe(201);
    const behaviorId = (await behavior.json()).id as number;
    const behaviors = await fetch(url('control', '/__control/behaviors'));
    expect(behaviors.status).toBe(200);
    expect(await behaviors.json()).toHaveLength(1);
    const deleted = await fetch(
      url('control', `/__control/behaviors/${behaviorId}`),
      { method: 'DELETE' },
    );
    expect(deleted.status).toBe(204);
    const missingBehavior = await fetch(
      url('control', `/__control/behaviors/${behaviorId}`),
      { method: 'DELETE' },
    );
    expect(missingBehavior.status).toBe(404);
    const invalidBehaviorId = await fetch(
      url('control', '/__control/behaviors/not-a-number'),
      { method: 'DELETE' },
    );
    expect(invalidBehaviorId.status).toBe(400);
    const deleteAll = await fetch(url('control', '/__control/behaviors'), {
      method: 'DELETE',
    });
    expect(deleteAll.status).toBe(204);
    const invalidReset = await postJson('control', '/__control/reset', {
      scope: 'unknown',
    });
    expect(invalidReset.status).toBe(400);
    const invalidBill = await fetch(url('control', '/__control/bills'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        biller: 'ELECTROCO',
        account_ref: '10000001',
        amount: 'bad',
      }),
    });
    expect(invalidBill.status).toBe(400);
    expect((await invalidBill.json()).error).toBe('INVALID_AMOUNT');
    const insertedBill = await fetch(url('control', '/__control/bills'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        biller: 'ELECTROCO',
        account_ref: '10000999',
        customer_name: 'Control Test',
        amount: '12.34',
        due_date: '2026-12-31',
      }),
    });
    expect(insertedBill.status).toBe(200);
    const queriedBill = await fetch(
      url('electroco', '/v1/bills?meter=10000999'),
    );
    expect(queriedBill.status).toBe(200);
    expect((await queriedBill.json()).amountDue).toBe('12.34');
    const requestList = await fetch(
      url('control', '/__control/requests?limit=1'),
    );
    expect(requestList.status).toBe(200);
    expect(await requestList.json()).toEqual([]);
    const invalidRequests = await fetch(
      url('control', '/__control/requests?limit=501'),
    );
    expect(invalidRequests.status).toBe(400);
    const invalidCallback = await postJson(
      'control',
      '/__control/callbacks/fire',
      { reference: 'missing', status: 'UNKNOWN' },
    );
    expect(invalidCallback.status).toBe(400);
    const invalidClock = await postJson('control', '/__control/clock', {
      frozen_at: 'not-a-time',
    });
    expect(invalidClock.status).toBe(400);

    const guarded = await createMockBillers(
      loadConfig({
        CONTROL_PORT: '0',
        ELECTROCO_PORT: '0',
        AQUACO_PORT: '0',
        TOPUPNET_PORT: '0',
        NETCO_PORT: 'off',
        BIND_HOST: '127.0.0.1',
        DB_PATH: ':memory:',
        CONTROL_TOKEN: 'contract-test-token',
      }),
    );
    try {
      const base = `http://127.0.0.1:${guarded.ports.control}/__control/health`;
      const denied = await fetch(base);
      expect(denied.status).toBe(401);
      const allowed = await fetch(base, {
        headers: { 'X-Control-Token': 'contract-test-token' },
      });
      expect(allowed.status).toBe(200);
    } finally {
      await guarded.close();
    }
  });

  it('deduplicates ElectroCo payments and rejects reference reuse with changed fields', async () => {
    const body = {
      reference: 'PL-DEDUP-1',
      meterNumber: '10000001',
      amount: '350.00',
    };
    const first = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const original = await first.json();
    expect(first.status).toBe(200);

    const replay = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(original);

    const conflict = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, meterNumber: '10000002' }),
    });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).errorCode).toBe('REFERENCE_CONFLICT');
    expect(
      (
        instance.db
          .prepare(
            "SELECT COUNT(*) AS n FROM payments WHERE biller = 'ELECTROCO'",
          )
          .get() as { n: number }
      ).n,
    ).toBe(1);

    const listed = await fetch(
      url(
        'control',
        '/__control/payments?biller=ELECTROCO&reference=PL-DEDUP-1',
      ),
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toHaveLength(1);

    const refused = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        reference: 'PL-REFUSED-1',
        meterNumber: '10000002',
        amount: '1.00',
      }),
    });
    expect(refused.status).toBe(422);
    const status = await fetch(url('electroco', '/v1/payments/PL-REFUSED-1'));
    expect(status.status).toBe(200);
    expect((await status.json()).status).toBe('REFUSED');
  });

  it('supports AquaCo partial payments and rejects XML declarations that could enable entities', async () => {
    const soap = (reference: string, amount: string) =>
      `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><PayBillRequest xmlns="urn:aquaco:billing:v1"><Reference>${reference}</Reference><AccountNumber>WA-100245</AccountNumber><Amount>${amount}</Amount></PayBillRequest></soap:Body></soap:Envelope>`;
    const first = await fetch(url('aquaco', '/ws'), {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: soap('PL-AQUA-1', '50.00'),
    });
    expect(first.status).toBe(200);
    expect(await first.text()).toContain('<ResultCode>0</ResultCode>');

    const tooMuch = await fetch(url('aquaco', '/ws'), {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: soap('PL-AQUA-2', '70.51'),
    });
    expect(await tooMuch.text()).toContain('<ResultCode>AQ-102</ResultCode>');

    const unsafe = await fetch(url('aquaco', '/ws'), {
      method: 'POST',
      headers: { 'content-type': 'text/xml' },
      body: `<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${soap('PL-AQUA-3', '1.00')}`,
    });
    expect(unsafe.status).toBe(500);
    expect(await unsafe.text()).toContain('<soap:Fault>');
  });

  it('accepts the ElectroCo v2 signature vector once and blocks nonce reuse', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const body =
      '{"payment_ref":"PL-20261201-000042","meter_no":"10000001","amount_piasters":35000}';
    const headers = {
      'content-type': 'application/json',
      'X-Key-Id': 'paylink-test',
      'X-Timestamp': '1796119200',
      'X-Nonce': '7f3a9c1e-5b2d-4e8a-9d61-0c4b8a2e1f10',
      'X-Signature':
        'ecbde55c12df17766b7649fd3aab06d9fe0307c25f805dd4a76c94aa185a747c',
    };
    const first = await fetch(url('electroco', '/v2/payments'), {
      method: 'POST',
      headers,
      body,
    });
    expect(first.status).toBe(200);
    expect((await first.json()).amount_piasters).toBe(35000);

    const replay = await fetch(url('electroco', '/v2/payments'), {
      method: 'POST',
      headers,
      body,
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).error.code).toBe('NONCE_REUSED');
  });

  it('skips payment processing after a before-mode infrastructure failure', async () => {
    const behavior = await postJson('control', '/__control/behaviors', {
      biller: 'ELECTROCO',
      operation: 'pay',
      delay_mode: 'before',
      http_status: 503,
      remaining: 1,
    });
    expect(behavior.status).toBe(201);
    const body = {
      reference: 'PL-BEFORE-1',
      meterNumber: '10000001',
      amount: '350.00',
    };
    const failed = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(failed.status).toBe(503);
    expect(
      (
        instance.db
          .prepare(
            "SELECT COUNT(*) AS n FROM payments WHERE reference = 'PL-BEFORE-1'",
          )
          .get() as { n: number }
      ).n,
    ).toBe(0);

    const retry = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(retry.status).toBe(200);
  });

  it('delivers, signs, duplicates, and manually fires TopUpNet callbacks', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const deliveries: Array<{ body: string; signature: string }> = [];
    const receiver: Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        deliveries.push({
          body: Buffer.concat(chunks).toString('utf8'),
          signature: String(req.headers['x-topupnet-signature']),
        });
        res.writeHead(204).end();
      });
    });
    await new Promise<void>((resolve) =>
      receiver.listen(0, '127.0.0.1', resolve),
    );
    const port = (receiver.address() as AddressInfo).port;
    try {
      const response = await postJson('topupnet', '/v1/topups', {
        reference: 'PL-CALLBACK-1',
        msisdn: '01000000005',
        amount: '50.00',
        callback_url: `http://127.0.0.1:${port}/callback`,
      });
      expect(response.status).toBe(202);
      expect(deliveries).toHaveLength(1);
      expect(JSON.parse(deliveries[0].body).status).toBe('SUCCESS');
      const expected = createHmac('sha256', 'test-secret-topupnet-callback')
        .update(deliveries[0].body)
        .digest('hex');
      expect(deliveries[0].signature).toBe(`sha256=${expected}`);
      const state = await fetch(url('topupnet', '/v1/topups/PL-CALLBACK-1'));
      expect((await state.json()).state).toBe('SUCCESS');
      const settlement = await fetch(
        url('topupnet', '/v1/settlements?date=2026-12-01'),
      );
      expect(settlement.status).toBe(200);
      expect(await settlement.text()).toContain('PL-CALLBACK-1');

      const fire = await postJson('control', '/__control/callbacks/fire', {
        reference: 'PL-CALLBACK-1',
        status: 'SUCCESS',
        times: 2,
      });
      expect(fire.status).toBe(200);
      expect(deliveries).toHaveLength(3);

      const failedBehavior = await postJson('control', '/__control/behaviors', {
        biller: 'TOPUPNET',
        operation: 'pay',
        reference: 'PL-CALLBACK-FAILED',
        callback_status: 'FAILED',
        callback_before_response: true,
      });
      expect(failedBehavior.status).toBe(201);
      const failed = await postJson('topupnet', '/v1/topups', {
        reference: 'PL-CALLBACK-FAILED',
        msisdn: '01000000001',
        amount: '10.00',
        callback_url: `http://127.0.0.1:${port}/callback`,
      });
      expect(failed.status).toBe(202);
      const failedState = await fetch(
        url('topupnet', '/v1/topups/PL-CALLBACK-FAILED'),
      );
      expect((await failedState.json()).state).toBe('FAILED');
    } finally {
      await new Promise<void>((resolve, reject) =>
        receiver.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('accepts NetCo batches and serves their processed results', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const upload = await fetch(url('netco', '/v1/batches'), {
      method: 'POST',
      headers: { 'content-type': 'text/csv' },
      body: 'reference,account,amount\nPL-NC-1,NC-5001,10.00\nPL-NC-2,NC-9999,5.00\n',
    });
    expect(upload.status).toBe(202);
    const { batch_id: batchId } = await upload.json();
    const result = await fetch(url('netco', `/v1/batches/${batchId}/result`));
    expect(result.status).toBe(200);
    const csv = await result.text();
    expect(csv).toContain('PL-NC-1,PAID,,NB-');
    expect(csv).toContain('PL-NC-2,REFUSED,ACCOUNT_NOT_FOUND,NB-');
    const settlement = await fetch(
      url('netco', '/v1/settlements?date=2026-12-01'),
    );
    expect(settlement.status).toBe(200);
    expect(await settlement.text()).toContain('PL-NC-1');
  });

  it('reports NetCo batches as processing until the control API processes them', async () => {
    const delayed = await createMockBillers(
      loadConfig({
        CONTROL_PORT: '0',
        ELECTROCO_PORT: '0',
        AQUACO_PORT: '0',
        TOPUPNET_PORT: '0',
        NETCO_PORT: '0',
        BIND_HOST: '127.0.0.1',
        DB_PATH: ':memory:',
        DELAY_SCALE: '1',
        NETCO_RESULT_DELAY_MS: '60000',
        REQUEST_LOG: 'off',
      }),
    );
    try {
      const upload = await fetch(
        `http://127.0.0.1:${delayed.ports.netco}/v1/batches`,
        {
          method: 'POST',
          headers: { 'content-type': 'text/csv' },
          body: 'reference,account,amount\nPL-NC-PENDING,NC-5001,10.00\n',
        },
      );
      expect(upload.status).toBe(202);
      const { batch_id: batchId } = await upload.json();
      const resultUrl = `http://127.0.0.1:${delayed.ports.netco}/v1/batches/${batchId}/result`;
      const pending = await fetch(resultUrl);
      expect(pending.status).toBe(202);
      expect((await pending.json()).status).toBe('PROCESSING');

      const process = await fetch(
        `http://127.0.0.1:${delayed.ports.control}/__control/netco/process`,
        { method: 'POST' },
      );
      expect(process.status).toBe(200);
      const result = await fetch(resultUrl);
      expect(result.status).toBe(200);
      expect(await result.text()).toContain('PL-NC-PENDING,PAID');
    } finally {
      await delayed.close();
    }
  });

  it('lists successful payments in settlement and applies additive overrides', async () => {
    await postJson('control', '/__control/clock', {
      frozen_at: '2026-12-01T10:00:00Z',
    });
    const payment = await fetch(url('electroco', '/v1/payments'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        reference: 'PL-SETTLE-1',
        meterNumber: '10000001',
        amount: '350.00',
      }),
    });
    expect(payment.status).toBe(200);

    const override = await postJson(
      'control',
      '/__control/settlement-overrides',
      {
        biller: 'ELECTROCO',
        business_date: '2026-12-01',
        mode: 'ADD',
        reference: 'PL-SETTLE-EXTRA',
        account_ref: '10000001',
        amount: '350.00',
        status: 'PAID',
      },
    );
    expect(override.status).toBe(201);
    const replace = await postJson(
      'control',
      '/__control/settlement-overrides',
      {
        biller: 'ELECTROCO',
        business_date: '2026-12-01',
        mode: 'REPLACE',
        reference: 'PL-SETTLE-1',
        amount: '1.00',
      },
    );
    expect(replace.status).toBe(201);
    const remove = await postJson(
      'control',
      '/__control/settlement-overrides',
      {
        biller: 'ELECTROCO',
        business_date: '2026-12-01',
        mode: 'REMOVE',
        reference: 'PL-SETTLE-EXTRA',
      },
    );
    expect(remove.status).toBe(201);
    const csvResponse = await fetch(
      url('electroco', '/v1/settlements?date=2026-12-01'),
    );
    expect(csvResponse.status).toBe(200);
    const csv = await csvResponse.text();
    expect(csv).toContain('PL-SETTLE-1');
    expect(csv).toContain('1.00');
    expect(csv).not.toContain('PL-SETTLE-EXTRA');
  });

  it('retries failed TopUpNet callbacks until the receiver accepts them', async () => {
    let deliveryAttempts = 0;
    const receiver = createServer((_req, res) => {
      deliveryAttempts += 1;
      res.writeHead(deliveryAttempts < 3 ? 503 : 204).end();
    });
    await new Promise<void>((resolve) =>
      receiver.listen(0, '127.0.0.1', resolve),
    );
    const port = (receiver.address() as AddressInfo).port;
    const retrying = await createMockBillers(
      loadConfig({
        CONTROL_PORT: '0',
        ELECTROCO_PORT: '0',
        AQUACO_PORT: '0',
        TOPUPNET_PORT: '0',
        NETCO_PORT: 'off',
        BIND_HOST: '127.0.0.1',
        DB_PATH: ':memory:',
        DELAY_SCALE: '1',
        TOPUPNET_CALLBACK_DELAY_MS: '0',
        TOPUPNET_CALLBACK_RETRIES_MS: '0,0',
        REQUEST_LOG: 'off',
      }),
    );
    try {
      const response = await fetch(
        `http://127.0.0.1:${retrying.ports.topupnet}/v1/topups`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            reference: 'PL-CALLBACK-RETRY',
            msisdn: '01000000001',
            amount: '10.00',
            callback_url: `http://127.0.0.1:${port}/callback`,
          }),
        },
      );
      expect(response.status).toBe(202);
      const deadline = Date.now() + 5000;
      let callback:
        | { status: string; attempts: number; last_http_status: number | null }
        | undefined;
      while (Date.now() < deadline) {
        callback = retrying.db
          .prepare(
            'SELECT status, attempts, last_http_status FROM callbacks WHERE payment_id = (SELECT id FROM payments WHERE reference = ?)',
          )
          .get('PL-CALLBACK-RETRY') as typeof callback;
        if (callback?.status === 'SENT') break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(callback).toEqual({
        status: 'SENT',
        attempts: 3,
        last_http_status: 204,
      });
    } finally {
      await retrying.close();
      await new Promise<void>((resolve, reject) =>
        receiver.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('leaves the designated TopUpNet number pending when callbacks are disabled', async () => {
    const accepted = await postJson('topupnet', '/v1/topups', {
      reference: 'PL-NO-CALLBACK',
      msisdn: '01000000003',
      amount: '10.00',
      callback_url: 'http://127.0.0.1:1/callback',
    });
    expect(accepted.status).toBe(202);
    expect((await accepted.json()).state).toBe('PENDING');
    const status = await fetch(url('topupnet', '/v1/topups/PL-NO-CALLBACK'));
    expect((await status.json()).state).toBe('PENDING');
  });

  it('persists payments and pending callbacks across service restarts', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'mock-billers-persist-'));
    const config = loadConfig({
      CONTROL_PORT: '0',
      ELECTROCO_PORT: '0',
      AQUACO_PORT: '0',
      TOPUPNET_PORT: '0',
      NETCO_PORT: 'off',
      BIND_HOST: '127.0.0.1',
      DB_PATH: join(directory, 'state.sqlite'),
      DELAY_SCALE: '1',
      ELECTROCO_DELAY_MS: '0',
      TOPUPNET_CALLBACK_DELAY_MS: '60000',
      REQUEST_LOG: 'off',
    });
    let first: MockBillersInstance | undefined;
    let restarted: MockBillersInstance | undefined;
    try {
      first = await createMockBillers(config);
      const electro = await fetch(
        `http://127.0.0.1:${first.ports.electroco}/v1/payments`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            reference: 'PL-PERSIST-1',
            meterNumber: '10000001',
            amount: '350.00',
          }),
        },
      );
      expect(electro.status).toBe(200);
      const topup = await fetch(
        `http://127.0.0.1:${first.ports.topupnet}/v1/topups`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            reference: 'PL-PERSIST-2',
            msisdn: '01000000001',
            amount: '10.00',
            callback_url: 'http://127.0.0.1:1/callback',
          }),
        },
      );
      expect(topup.status).toBe(202);
      expect(
        (
          first.db
            .prepare(
              "SELECT COUNT(*) AS n FROM callbacks WHERE status = 'PENDING'",
            )
            .get() as { n: number }
        ).n,
      ).toBe(1);
      await first.close();
      first = undefined;

      restarted = await createMockBillers(config);
      expect(
        (
          restarted.db
            .prepare(
              "SELECT status FROM payments WHERE reference = 'PL-PERSIST-1'",
            )
            .get() as { status: string }
        ).status,
      ).toBe('PAID');
      expect(
        (
          restarted.db
            .prepare(
              "SELECT COUNT(*) AS n FROM callbacks WHERE status = 'PENDING'",
            )
            .get() as { n: number }
        ).n,
      ).toBe(1);
      const status = await fetch(
        `http://127.0.0.1:${restarted.ports.topupnet}/v1/topups/PL-PERSIST-2`,
      );
      expect((await status.json()).state).toBe('PENDING');
    } finally {
      await restarted?.close();
      await first?.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
