import { createHash, createHmac, randomUUID } from 'node:crypto';
import { Money } from '@repo/shared-kernel';
import { DomainValidationError } from '../../../../common/errors/domain.error.js';
import type {
  BillerCapabilities,
  BillerInputs,
  BillerPaymentRequest,
  BillerPaymentResult,
  BillerStatusResult,
  BillInquiryRequest,
  BillInquiryResult,
} from '../../application/biller-adapter.types.js';
import type { BillerAdapter } from '../../application/ports/biller-adapter.port.js';
import {
  refused,
  refusalReasonForErrorCode,
} from './electroco.adapter-helpers.js';
import type { ElectroCoConfig } from './electroco.config.js';

type JsonRecord = Record<string, unknown>;
type HttpOutcome =
  | {
      readonly kind: 'RESPONSE';
      readonly status: number;
      readonly body: unknown;
    }
  | { readonly kind: 'NOT_SENT' }
  | { readonly kind: 'UNKNOWN' };

const NOT_SENT_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

export class ElectroCoV2Adapter implements BillerAdapter {
  readonly code = 'ELECTROCO';
  readonly capabilities: BillerCapabilities = {
    liveInquiry: true,
    asyncPayments: false,
  };

  private readonly keyId: string;
  private readonly signingSecret: string;

  constructor(private readonly config: ElectroCoConfig) {
    if (config.apiVersion !== 'v2' || !config.keyId || !config.signingSecret) {
      throw new Error(
        'ElectroCo v2 requires ELECTROCO_API_VERSION=v2, ELECTROCO_V2_KEY_ID and ELECTROCO_V2_SECRET',
      );
    }
    this.keyId = config.keyId;
    this.signingSecret = config.signingSecret;
  }

  async inquire(request: BillInquiryRequest): Promise<BillInquiryResult> {
    const meterNumber = requireMeterNumber(request.inputs);
    const outcome = await this.send(
      'GET',
      `/v2/bills?meter_no=${encodeURIComponent(meterNumber)}`,
    );
    if (outcome.kind !== 'RESPONSE') return { status: 'UNAVAILABLE' };
    if (
      outcome.status === 404 &&
      errorCode(outcome.body) === 'METER_NOT_FOUND'
    ) {
      return { status: 'NOT_FOUND' };
    }
    if (outcome.status !== 200 || !isRecord(outcome.body)) {
      return { status: 'UNAVAILABLE' };
    }

    const body = outcome.body;
    const amountDue = moneyFromPiasters(body.amount_due_piasters);
    if (
      body.meter_no !== meterNumber ||
      amountDue === undefined ||
      amountDue.isZero() ||
      amountDue.isNegative() ||
      (body.currency !== undefined && body.currency !== 'EGP')
    ) {
      return { status: 'UNAVAILABLE' };
    }

    return {
      status: 'FOUND',
      amountDue,
      ...(typeof body.bill_id === 'string' ? { billRef: body.bill_id } : {}),
      ...(typeof body.customer_name === 'string'
        ? { customerName: body.customer_name }
        : {}),
      ...(typeof body.due_date === 'string' ? { dueDate: body.due_date } : {}),
    };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    const meterNumber = requireMeterNumber(request.inputs);
    const amountPiasters = toPiasters(request.amount);
    const outcome = await this.send('POST', '/v2/payments', {
      payment_ref: request.reference,
      meter_no: meterNumber,
      amount_piasters: amountPiasters,
    });

    if (outcome.kind === 'NOT_SENT') return refused('BILLER_UNAVAILABLE');
    if (outcome.kind !== 'RESPONSE') return { status: 'TIMEOUT' };

    if (outcome.status === 200) {
      return readPaid(outcome.body, request.reference) ?? { status: 'TIMEOUT' };
    }

    if (outcome.status >= 400 && outcome.status < 500) {
      const code = errorCode(outcome.body);
      return refused(
        code === undefined
          ? 'REJECTED_BY_BILLER'
          : refusalReasonForErrorCode(code),
      );
    }
    return { status: 'TIMEOUT' };
  }

  async queryStatus(reference: string): Promise<BillerStatusResult> {
    const outcome = await this.send(
      'GET',
      `/v2/payments/${encodeURIComponent(reference)}`,
    );
    if (outcome.kind !== 'RESPONSE') return { status: 'TIMEOUT' };
    if (
      outcome.status === 404 &&
      errorCode(outcome.body) === 'PAYMENT_NOT_FOUND'
    ) {
      return { status: 'NOT_FOUND' };
    }
    if (outcome.status !== 200) return { status: 'TIMEOUT' };
    return (
      readPaid(outcome.body, reference) ??
      readRefused(outcome.body) ?? { status: 'TIMEOUT' }
    );
  }

  private async send(
    method: 'GET' | 'POST',
    path: string,
    body?: Readonly<Record<string, string | number>>,
  ): Promise<HttpOutcome> {
    const target = new URL(
      path.replace(/^\/+/, ''),
      `${this.config.baseUrl.replace(/\/+$/, '')}/`,
    );
    // The gateway removes its routing prefix before forwarding, so sign the
    // provider-visible request target rather than the private binding path.
    const requestTarget = path;
    const bodyText = body === undefined ? '' : JSON.stringify(body);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const nonce = randomUUID();
    const bodyHash = createHash('sha256').update(bodyText).digest('hex');
    const canonical = [method, requestTarget, timestamp, nonce, bodyHash].join(
      '\n',
    );
    const signature = createHmac('sha256', this.signingSecret)
      .update(canonical)
      .digest('hex');

    try {
      const response = await fetch(target, {
        method,
        headers: {
          Accept: 'application/json',
          'X-Key-Id': this.keyId,
          'X-Timestamp': timestamp,
          'X-Nonce': nonce,
          'X-Signature': signature,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: bodyText }),
        signal: AbortSignal.timeout(this.config.timeoutMs),
        redirect: 'manual',
      });
      return {
        kind: 'RESPONSE',
        status: response.status,
        body: parseJson(await response.text()),
      };
    } catch (error) {
      return wasNeverSent(error) ? { kind: 'NOT_SENT' } : { kind: 'UNKNOWN' };
    }
  }
}

function requireMeterNumber(inputs: BillerInputs): string {
  const meterNumber = inputs.meterNumber;
  if (typeof meterNumber !== 'string' || meterNumber.length === 0) {
    throw new DomainValidationError(
      'ElectroCo needs a meter number',
      'BILLER_INPUT_MISSING',
      { biller: 'ELECTROCO', field: 'meterNumber' },
    );
  }
  return meterNumber;
}

function toPiasters(amount: Money): number {
  if (amount.currency !== 'EGP') {
    throw new DomainValidationError(
      `ElectroCo only accepts EGP, got ${amount.currency}`,
      'BILLER_CURRENCY_NOT_SUPPORTED',
      { biller: 'ELECTROCO', currency: amount.currency },
    );
  }
  if (amount.isNegative() || amount.isZero()) {
    throw new DomainValidationError(
      'ElectroCo amount must be positive',
      'BILLER_AMOUNT_INVALID',
      { biller: 'ELECTROCO', amount: amount.amount },
    );
  }
  const decimal = amount.toFixed(2);
  if (!amount.equals(new Money(decimal, 'EGP'))) {
    throw new DomainValidationError(
      `ElectroCo cannot take ${amount.amount} EGP: more than 2 decimals`,
      'BILLER_AMOUNT_PRECISION',
      { biller: 'ELECTROCO', amount: amount.amount },
    );
  }
  const [whole = '', fractional = '00'] = decimal.split('.');
  const piasters = Number(whole) * 100 + Number(fractional);
  if (!Number.isSafeInteger(piasters) || piasters <= 0) {
    throw new DomainValidationError(
      'ElectroCo amount must be a positive safe number of piasters',
      'BILLER_AMOUNT_INVALID',
      { biller: 'ELECTROCO', amount: decimal },
    );
  }
  return piasters;
}

function moneyFromPiasters(value: unknown): Money | undefined {
  if (!Number.isSafeInteger(value) || typeof value !== 'number' || value < 0) {
    return undefined;
  }
  const whole = Math.trunc(value / 100);
  const fractional = String(value % 100).padStart(2, '0');
  try {
    return new Money(`${whole}.${fractional}`, 'EGP');
  } catch {
    return undefined;
  }
}

function readPaid(
  body: unknown,
  expectedReference: string,
): BillerPaymentResult | undefined {
  if (
    !isRecord(body) ||
    body.status !== 'PAID' ||
    body.payment_ref !== expectedReference ||
    typeof body.electro_ref !== 'string' ||
    body.electro_ref.length === 0
  ) {
    return undefined;
  }
  return { status: 'PAID', billerReference: body.electro_ref };
}

function readRefused(body: unknown): BillerPaymentResult | undefined {
  if (!isRecord(body) || body.status !== 'REFUSED') return undefined;
  const code = errorCode(body);
  return refused(
    code === undefined ? 'REJECTED_BY_BILLER' : refusalReasonForErrorCode(code),
  );
}

function errorCode(value: unknown): string | undefined {
  if (!isRecord(value) || !isRecord(value.error)) return undefined;
  return typeof value.error.code === 'string' ? value.error.code : undefined;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function wasNeverSent(error: unknown): boolean {
  const codes = collectErrorCodes(error);
  return (
    codes.length > 0 && codes.every((code) => NOT_SENT_ERROR_CODES.has(code))
  );
}

function collectErrorCodes(error: unknown, depth = 0): string[] {
  if (depth > 3 || typeof error !== 'object' || error === null) return [];
  const record = error as Record<string, unknown>;
  const own = typeof record.code === 'string' ? [record.code] : [];
  const nested = Array.isArray(record.errors)
    ? record.errors.flatMap((inner: unknown) =>
        collectErrorCodes(inner, depth + 1),
      )
    : [];
  return [...own, ...nested, ...collectErrorCodes(record.cause, depth + 1)];
}
