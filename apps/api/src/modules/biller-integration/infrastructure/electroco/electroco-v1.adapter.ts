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
  ELECTROCO_CODE,
  refused,
  refusalReasonForErrorCode,
} from './electroco.adapter-helpers.js';
import {
  readElectroCoConfig,
  type ElectroCoConfig,
} from './electroco.config.js';
import { ElectroCoV2Adapter } from './electroco-v2.adapter.js';

/**
 * Errors that mean the request never left this machine: the connection was
 * refused or the host cannot be found. Nothing was sent, so nothing was paid.
 * Any other failure (a timeout, a reset connection) leaves the outcome unknown.
 */
const NOT_SENT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/** What happened on the wire, before anyone interprets the answer. */
type HttpOutcome =
  | {
      readonly kind: 'RESPONSE';
      readonly status: number;
      readonly body: unknown;
    }
  | { readonly kind: 'NOT_SENT' }
  | { readonly kind: 'UNKNOWN' };

/**
 * Configured ElectroCo adapter, defaulting to v1 for backward compatibility.
 *
 * The registry keeps one adapter for ELECTROCO; ELECTROCO_API_VERSION selects
 * the v1 or signed v2 wire protocol without changing the canonical port.
 *
 * Rules this class follows (see the BillerAdapter port):
 * - it never throws for something the biller can do: refusals, "not found",
 *   timeouts and broken replies come back as results;
 * - it sends PayLink's payment reference, and the biller deduplicates on it,
 *   so repeating `pay` is safe;
 * - an answer that cannot be trusted (5xx, a reset connection, a reply that
 *   cannot be read) is TIMEOUT, so the money stays held until the outcome is known.
 *
 * It throws only for a bug in PayLink: a missing meter number, a currency
 * other than EGP or an amount with more than 2 decimals.
 */
export class ElectroCoV1Adapter implements BillerAdapter {
  readonly code = ELECTROCO_CODE;
  readonly capabilities: BillerCapabilities = {
    liveInquiry: true,
    asyncPayments: false,
  };

  /**
   * No decorators on purpose: Nest creates the class with no arguments, so the
   * registry stays a single line. Tests pass their own settings.
   */
  private readonly v2Adapter: ElectroCoV2Adapter | undefined;

  constructor(
    private readonly config: ElectroCoConfig = readElectroCoConfig(),
  ) {
    if (config.apiVersion === 'v2') {
      this.v2Adapter = new ElectroCoV2Adapter(config);
    }
  }

  async inquire(request: BillInquiryRequest): Promise<BillInquiryResult> {
    if (this.v2Adapter) return this.v2Adapter.inquire(request);

    const meterNumber = requireMeterNumber(request.inputs);

    const outcome = await this.send(
      'GET',
      `/v1/bills?meter=${encodeURIComponent(meterNumber)}`,
    );

    if (outcome.kind !== 'RESPONSE') {
      return { status: 'UNAVAILABLE' };
    }

    if (outcome.status === 200) {
      return readBill(outcome.body) ?? { status: 'UNAVAILABLE' };
    }

    if (
      outcome.status === 404 &&
      errorCodeOf(outcome.body) === 'METER_NOT_FOUND'
    ) {
      return { status: 'NOT_FOUND' };
    }

    return { status: 'UNAVAILABLE' };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    if (this.v2Adapter) return this.v2Adapter.pay(request);

    const meterNumber = requireMeterNumber(request.inputs);
    const amount = toBillerAmount(request.amount);

    const outcome = await this.send('POST', '/v1/payments', {
      reference: request.reference,
      meterNumber,
      amount,
    });

    if (outcome.kind === 'NOT_SENT') {
      return refused('BILLER_UNAVAILABLE');
    }

    if (outcome.kind === 'UNKNOWN') {
      return { status: 'TIMEOUT' };
    }

    const { status, body } = outcome;

    if (status === 200) {
      return readPaid(body) ?? { status: 'TIMEOUT' };
    }

    if (
      status === 422 ||
      (status === 404 && errorCodeOf(body) === 'METER_NOT_FOUND')
    ) {
      return readRefusal(body) ?? { status: 'TIMEOUT' };
    }

    // Any other 4xx means the biller looked at the request and did not accept
    // it, so nothing was paid. A 5xx or anything else is ambiguous.
    if (status >= 400 && status < 500) {
      return refused('REJECTED_BY_BILLER');
    }

    return { status: 'TIMEOUT' };
  }

  async queryStatus(reference: string): Promise<BillerStatusResult> {
    if (this.v2Adapter) return this.v2Adapter.queryStatus(reference);

    const outcome = await this.send(
      'GET',
      `/v1/payments/${encodeURIComponent(reference)}`,
    );

    if (outcome.kind !== 'RESPONSE') {
      return { status: 'TIMEOUT' };
    }

    const { status, body } = outcome;

    if (status === 404 && errorCodeOf(body) === 'PAYMENT_NOT_FOUND') {
      return { status: 'NOT_FOUND' };
    }

    if (status === 200) {
      return readPaid(body) ?? readRefusal(body) ?? { status: 'TIMEOUT' };
    }

    // The status could not be learned, so the payment stays as it was.
    return { status: 'TIMEOUT' };
  }

  /** One HTTP call with the read timeout. It never throws. */
  private async send(
    method: 'GET' | 'POST',
    path: string,
    body?: Readonly<Record<string, string>>,
  ): Promise<HttpOutcome> {
    const baseUrl = this.config.baseUrl.replace(/\/+$/, '');

    try {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers:
          body === undefined
            ? { Accept: 'application/json' }
            : {
                Accept: 'application/json',
                'Content-Type': 'application/json',
              },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // The timeout covers connecting, waiting and reading the whole answer.
        signal: AbortSignal.timeout(this.config.timeoutMs),
        // Never follow a redirect: replaying a payment somewhere else is not safe.
        // A 3xx answer is not a clear outcome, so it ends up as TIMEOUT.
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

// ---- Requests: PayLink's canonical values to ElectroCo's wire format ----

function requireMeterNumber(inputs: BillerInputs): string {
  const meterNumber = inputs.meterNumber;

  if (typeof meterNumber !== 'string' || meterNumber.length === 0) {
    throw new DomainValidationError(
      'ElectroCo needs a meter number',
      'BILLER_INPUT_MISSING',
      { biller: ELECTROCO_CODE, field: 'meterNumber' },
    );
  }

  return meterNumber;
}

/** ElectroCo v1 takes pounds as a decimal string with exactly 2 decimals. */
function toBillerAmount(amount: Money): string {
  if (amount.currency !== 'EGP') {
    throw new DomainValidationError(
      `ElectroCo only accepts EGP, got ${amount.currency}`,
      'BILLER_CURRENCY_NOT_SUPPORTED',
      { biller: ELECTROCO_CODE, currency: amount.currency },
    );
  }
  const text = amount.toFixed(2);

  // Rounding here would silently change what the customer pays.
  if (!amount.equals(new Money(text, 'EGP'))) {
    throw new DomainValidationError(
      `ElectroCo cannot take ${amount.amount} EGP: more than 2 decimals`,
      'BILLER_AMOUNT_PRECISION',
      { biller: ELECTROCO_CODE, amount: amount.amount },
    );
  }

  return text;
}

// ---- Answers: ElectroCo's wire format to canonical results ----

function readBill(body: unknown): BillInquiryResult | undefined {
  if (!isRecord(body) || typeof body.amountDue !== 'string') {
    return undefined;
  }

  if (body.currency !== undefined && body.currency !== 'EGP') {
    return undefined;
  }

  let amountDue: Money;
  try {
    amountDue = new Money(body.amountDue, 'EGP');
  } catch {
    return undefined;
  }

  if (amountDue.isZero() || amountDue.isNegative()) {
    return undefined;
  }

  return {
    status: 'FOUND',
    amountDue,
    ...(typeof body.billRef === 'string'
      ? { billRef: body.billRef }
      : typeof body.billId === 'string'
        ? { billRef: body.billId }
        : {}),
    ...(typeof body.customerName === 'string'
      ? { customerName: body.customerName }
      : {}),
    ...(typeof body.dueDate === 'string' ? { dueDate: body.dueDate } : {}),
  };
}

function readPaid(body: unknown): BillerPaymentResult | undefined {
  if (
    isRecord(body) &&
    body.status === 'PAID' &&
    (typeof body.electroRef === 'string' ||
      typeof body.receiptNo === 'string') &&
    String(body.electroRef ?? body.receiptNo).length > 0
  ) {
    return {
      status: 'PAID',
      billerReference: String(body.electroRef ?? body.receiptNo),
    };
  }

  return undefined;
}

function readRefusal(body: unknown): BillerPaymentResult | undefined {
  if (!isRecord(body) || body.status !== 'REFUSED') {
    return undefined;
  }

  const errorCode = typeof body.errorCode === 'string' ? body.errorCode : '';

  return refused(refusalReasonForErrorCode(errorCode));
}

function errorCodeOf(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined;
  if (typeof body.errorCode === 'string') return body.errorCode;
  return typeof body.error === 'string' ? body.error : undefined;
}

// ---- Small helpers ----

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

/**
 * True when the error shows the connection failed before any request was sent.
 * Node reports it on the error, on its `cause`, or on each entry of an
 * AggregateError (one per address tried), so all of them are checked.
 */
function wasNeverSent(error: unknown): boolean {
  const codes = collectErrorCodes(error);

  return (
    codes.length > 0 && codes.every((code) => NOT_SENT_ERROR_CODES.has(code))
  );
}

function collectErrorCodes(error: unknown, depth = 0): string[] {
  if (depth > 3 || !isRecord(error)) {
    return [];
  }

  const own = typeof error.code === 'string' ? [error.code] : [];
  const nested = Array.isArray(error.errors)
    ? error.errors.flatMap((inner: unknown) =>
        collectErrorCodes(inner, depth + 1),
      )
    : [];
  const cause = collectErrorCodes(error.cause, depth + 1);

  // A wrapper without a code (undici's "fetch failed") says nothing by itself.
  return [...own, ...nested, ...cause];
}
