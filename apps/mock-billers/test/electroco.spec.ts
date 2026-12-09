import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createElectroco } from '../src/billers/electroco.js';
import { createBillerApp } from '../src/server.js';

const NOW = new Date('2026-12-09T10:00:00.000Z');

let app: ReturnType<typeof createBillerApp>['app'];

beforeEach(() => {
  app = createBillerApp(createElectroco({ now: () => NOW })).app;
});

const pay = (body: Record<string, unknown>) => request(app).post('/v1/payments').send(body);

const control = (settings: Record<string, unknown>) =>
  request(app).post('/__control').send(settings).expect(200);

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

describe('ElectroCo v1: bill inquiry by meter number', () => {
  it('returns the bill of a known meter', async () => {
    const response = await request(app).get('/v1/bills/12345678');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      meterNumber: '12345678',
      customerName: 'Ahmed Hassan',
      billRef: 'EB-12345678-2026-12',
      amountDue: '200.00',
      currency: 'EGP',
      dueDate: '2026-12-31',
    });
  });

  it('writes the amount due as an exact decimal string', async () => {
    const response = await request(app).get('/v1/bills/87654321');

    expect(response.body.amountDue).toBe('350.75');
  });

  it('answers 404 METER_NOT_FOUND for an unknown meter', async () => {
    const response = await request(app).get('/v1/bills/00000000');

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('METER_NOT_FOUND');
  });

  it('is slowed by delayMs like every business route', async () => {
    await control({ delayMs: 80 });

    const start = performance.now();
    await request(app).get('/v1/bills/12345678').expect(200);

    expect(performance.now() - start).toBeGreaterThanOrEqual(70);
  });
});

describe('ElectroCo v1: payment', () => {
  it('confirms a payment of the full bill with a receipt number', async () => {
    const response = await pay({
      reference: 'PL-1001',
      meterNumber: '12345678',
      amount: '200.00',
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'PAID',
      reference: 'PL-1001',
      receiptNo: 'EC-000001',
      amount: '200.00',
    });
  });

  it('accepts a partial payment', async () => {
    const response = await pay({
      reference: 'PL-1002',
      meterNumber: '12345678',
      amount: '199.99',
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('PAID');
  });

  it('refuses an amount above the bill, even by one piaster', async () => {
    const response = await pay({
      reference: 'PL-1003',
      meterNumber: '12345678',
      amount: '200.01',
    });

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({
      status: 'REFUSED',
      errorCode: 'AMOUNT_EXCEEDS_BILL',
    });
  });

  it('refuses a payment for an unknown meter', async () => {
    const response = await pay({
      reference: 'PL-1004',
      meterNumber: '00000000',
      amount: '50.00',
    });

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({
      status: 'REFUSED',
      errorCode: 'METER_NOT_FOUND',
    });
  });

  it('numbers receipts in the order payments arrive', async () => {
    const first = await pay({ reference: 'A', meterNumber: '12345678', amount: '10.00' });
    const second = await pay({ reference: 'B', meterNumber: '12345678', amount: '10.00' });

    expect([first.body.receiptNo, second.body.receiptNo]).toEqual([
      'EC-000001',
      'EC-000002',
    ]);
  });

  describe('deduplication by reference', () => {
    it('returns the first outcome for a repeated reference and pays once', async () => {
      const body = { reference: 'PL-2001', meterNumber: '12345678', amount: '200.00' };

      const first = await pay(body);
      const second = await pay(body);

      expect(second.status).toBe(200);
      expect(second.body).toEqual(first.body);

      const settlement = await request(app).get('/settlement');
      expect(settlement.text.trim().split('\n')).toHaveLength(2);
    });

    it('keeps the first outcome even if the request differs the second time', async () => {
      const first = await pay({
        reference: 'PL-2002',
        meterNumber: '12345678',
        amount: '100.00',
      });
      const second = await pay({
        reference: 'PL-2002',
        meterNumber: '87654321',
        amount: '300.00',
      });

      expect(second.body).toEqual(first.body);
    });

    it('does not use up receipt numbers on repeated requests', async () => {
      await pay({ reference: 'A', meterNumber: '12345678', amount: '10.00' });
      await pay({ reference: 'A', meterNumber: '12345678', amount: '10.00' });
      const next = await pay({ reference: 'B', meterNumber: '12345678', amount: '10.00' });

      expect(next.body.receiptNo).toBe('EC-000002');
    });

    it('repeats a refusal too, even when the biller works again', async () => {
      await control({ failWith: 'PAYMENT_REJECTED' });
      const body = { reference: 'PL-2003', meterNumber: '12345678', amount: '200.00' };
      const first = await pay(body);
      await control({ failWith: null });

      const second = await pay(body);

      expect(first.status).toBe(422);
      expect(second.status).toBe(422);
      expect(second.body).toEqual(first.body);
    });
  });

  describe('invalid requests', () => {
    it.each([
      ['a missing reference', { meterNumber: '12345678', amount: '10.00' }],
      ['a missing meter', { reference: 'X', amount: '10.00' }],
      ['a missing amount', { reference: 'X', meterNumber: '12345678' }],
      ['a JSON number as amount', { reference: 'X', meterNumber: '12345678', amount: 10 }],
      ['an amount of zero', { reference: 'X', meterNumber: '12345678', amount: '0.00' }],
      ['a negative amount', { reference: 'X', meterNumber: '12345678', amount: '-5.00' }],
      ['three decimals', { reference: 'X', meterNumber: '12345678', amount: '1.005' }],
      ['a reference with spaces', { reference: 'a b', meterNumber: '12345678', amount: '1' }],
    ])('answers 400 for %s', async (_name, body) => {
      const response = await pay(body);

      expect(response.status).toBe(400);
      expect(response.body.error).toBe('INVALID_REQUEST');
      expect(response.body.details.length).toBeGreaterThan(0);
    });

    it('answers 400 for a body that is not an object', async () => {
      const response = await request(app).post('/v1/payments').send([]);

      expect(response.status).toBe(400);
    });

    it('does not record an invalid request', async () => {
      await pay({ reference: 'PL-3001', meterNumber: '12345678', amount: 'abc' });

      await request(app).get('/v1/payments/PL-3001').expect(404);
    });
  });
});

describe('ElectroCo v1: payment status by reference', () => {
  it('reports a confirmed payment', async () => {
    await pay({ reference: 'PL-4001', meterNumber: '12345678', amount: '200.00' });

    const response = await request(app).get('/v1/payments/PL-4001');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'PAID',
      reference: 'PL-4001',
      receiptNo: 'EC-000001',
      amount: '200.00',
    });
  });

  it('reports a refused payment with ElectroCo error code', async () => {
    await pay({ reference: 'PL-4002', meterNumber: '00000000', amount: '10.00' });

    const response = await request(app).get('/v1/payments/PL-4002');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'REFUSED',
      errorCode: 'METER_NOT_FOUND',
    });
  });

  it('answers 404 PAYMENT_NOT_FOUND for a reference it never received (D2-099)', async () => {
    const response = await request(app).get('/v1/payments/PL-NEVER-SENT');

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('PAYMENT_NOT_FOUND');
  });
});

describe('ElectroCo v1: GET /settlement', () => {
  it('lists only the header when nothing was received', async () => {
    const response = await request(app).get('/settlement');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/csv/);
    expect(response.text).toBe('reference,billerReference,amount,status,paidAt\n');
  });

  it('lists every confirmed payment in arrival order', async () => {
    await pay({ reference: 'PL-5001', meterNumber: '12345678', amount: '200.00' });
    await pay({ reference: 'PL-5002', meterNumber: '87654321', amount: '350.75' });

    const response = await request(app).get('/settlement');

    expect(response.text).toBe(
      [
        'reference,billerReference,amount,status,paidAt',
        'PL-5001,EC-000001,200.00,PAID,2026-12-09T10:00:00.000Z',
        'PL-5002,EC-000002,350.75,PAID,2026-12-09T10:00:00.000Z',
        '',
      ].join('\n'),
    );
  });

  it('leaves out refused payments', async () => {
    await pay({ reference: 'PL-5003', meterNumber: '00000000', amount: '10.00' });
    await pay({ reference: 'PL-5004', meterNumber: '12345678', amount: '10.00' });

    const response = await request(app).get('/settlement');

    expect(response.text).not.toContain('PL-5003');
    expect(response.text).toContain('PL-5004');
  });
});

describe('ElectroCo v1: failure controls', () => {
  it('refuses payments with the code set in failWith, and records them', async () => {
    await control({ failWith: 'PAYMENT_REJECTED' });

    const response = await pay({
      reference: 'PL-6001',
      meterNumber: '12345678',
      amount: '200.00',
    });
    await control({ failWith: null });
    const status = await request(app).get('/v1/payments/PL-6001');

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({
      status: 'REFUSED',
      errorCode: 'PAYMENT_REJECTED',
    });
    expect(status.body).toMatchObject({ status: 'REFUSED', errorCode: 'PAYMENT_REJECTED' });
  });

  it('still answers inquiries while payments are set to be refused', async () => {
    await control({ failWith: 'PAYMENT_REJECTED' });

    await request(app).get('/v1/bills/12345678').expect(200);
  });

  it('answers 500 and records nothing for SERVER_ERROR', async () => {
    await control({ failWith: 'SERVER_ERROR' });
    const response = await pay({
      reference: 'PL-6002',
      meterNumber: '12345678',
      amount: '200.00',
    });
    await control({ failWith: null });

    expect(response.status).toBe(500);
    await request(app).get('/v1/payments/PL-6002').expect(404);
  });

  it('still processes a slow payment after the caller gave up (hard case 2)', async () => {
    await control({ delayMs: 150 });

    await expect(
      pay({ reference: 'PL-6003', meterNumber: '12345678', amount: '200.00' }).timeout(30),
    ).rejects.toThrow();

    await control({ delayMs: 0 });
    await sleep(250);
    const status = await request(app).get('/v1/payments/PL-6003');

    expect(status.body).toMatchObject({ status: 'PAID', reference: 'PL-6003' });
  });

  it('forgets payments and restarts receipt numbers on reset', async () => {
    await pay({ reference: 'PL-6004', meterNumber: '12345678', amount: '200.00' });

    await request(app).post('/__control/reset').expect(200);

    await request(app).get('/v1/payments/PL-6004').expect(404);
    const again = await pay({
      reference: 'PL-6005',
      meterNumber: '12345678',
      amount: '200.00',
    });
    expect(again.body.receiptNo).toBe('EC-000001');
    const settlement = await request(app).get('/settlement');
    expect(settlement.text).not.toContain('PL-6004');
  });

  it('keeps separate data per ElectroCo instance', async () => {
    const other = createBillerApp(createElectroco({ now: () => NOW })).app;
    await pay({ reference: 'PL-6006', meterNumber: '12345678', amount: '200.00' });

    await request(other).get('/v1/payments/PL-6006').expect(404);
  });
});
