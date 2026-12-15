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
import { readTopUpNetConfig, type TopUpNetConfig } from './topupnet.config.js';

export const TOPUPNET_CODE = 'TOPUPNET';
const MSISDN_PATTERN = /^01[0125]\d{8}$/;
const REFUSAL_MESSAGES = {
  INVALID_ACCOUNT: 'TopUpNet does not recognise this mobile number',
  AMOUNT_NOT_ACCEPTED: 'TopUpNet does not accept this amount',
  BILLER_UNAVAILABLE: 'TopUpNet could not be reached',
  REJECTED_BY_BILLER: 'TopUpNet rejected the top-up',
} as const;
const NOT_SENT_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

type JsonRecord = Record<string, unknown>;
type HttpOutcome =
  | {
      readonly kind: 'RESPONSE';
      readonly status: number;
      readonly body: unknown;
    }
  | { readonly kind: 'NOT_SENT' }
  | { readonly kind: 'UNKNOWN' };

export class TopUpNetAdapter implements BillerAdapter {
  readonly code = TOPUPNET_CODE;
  readonly capabilities: BillerCapabilities = {
    liveInquiry: false,
    asyncPayments: true,
  };

  constructor(
    private readonly config: Pick<
      TopUpNetConfig,
      'baseUrl' | 'callbackUrl' | 'timeoutMs'
    > = readTopUpNetConfig(),
  ) {}

  async inquire(_request: BillInquiryRequest): Promise<BillInquiryResult> {
    return { status: 'NOT_SUPPORTED' };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    const msisdn = requireMsisdn(request.inputs);
    const amount = toTopUpNetAmount(request.amount);
    const outcome = await this.send('POST', '/v1/topups', {
      reference: request.reference,
      msisdn,
      amount,
      callback_url: this.config.callbackUrl,
    });

    if (outcome.kind === 'NOT_SENT') return refused('BILLER_UNAVAILABLE');
    if (outcome.kind !== 'RESPONSE') return { status: 'TIMEOUT' };

    const { status, body } = outcome;
    if (status === 202) {
      if (
        !isRecord(body) ||
        body.status !== 'ACCEPTED' ||
        body.reference !== request.reference
      ) {
        return { status: 'TIMEOUT' };
      }
      return {
        status: 'ACCEPTED_PENDING',
        ...(nonEmptyString(body.topup_id)
          ? { billerReference: body.topup_id.trim() }
          : {}),
      };
    }

    if (status === 409) {
      return refused('REJECTED_BY_BILLER');
    }

    if (status === 422) {
      const code = errorCode(body);
      if (code === 'INVALID_MSISDN') return refused('INVALID_ACCOUNT');
      if (code === 'INVALID_AMOUNT') return refused('AMOUNT_NOT_ACCEPTED');
      return refused('REJECTED_BY_BILLER');
    }

    if (status >= 400 && status < 500) {
      return refused('REJECTED_BY_BILLER');
    }
    return { status: 'TIMEOUT' };
  }

  async queryStatus(reference: string): Promise<BillerStatusResult> {
    const outcome = await this.send(
      'GET',
      `/v1/topups/${encodeURIComponent(reference)}`,
    );
    if (outcome.kind !== 'RESPONSE') return { status: 'TIMEOUT' };

    if (
      outcome.status === 404 &&
      errorCode(outcome.body) === 'TOPUP_NOT_FOUND'
    ) {
      return { status: 'NOT_FOUND' };
    }
    if (outcome.status !== 200 || !isRecord(outcome.body)) {
      return { status: 'TIMEOUT' };
    }

    const {
      state,
      topup_id: topupId,
      reference: returnedReference,
    } = outcome.body;
    if (returnedReference !== reference) return { status: 'TIMEOUT' };
    if (state === 'PENDING') {
      return {
        status: 'ACCEPTED_PENDING',
        ...(nonEmptyString(topupId) ? { billerReference: topupId.trim() } : {}),
      };
    }
    if (state === 'SUCCESS' && nonEmptyString(topupId)) {
      return { status: 'PAID', billerReference: topupId.trim() };
    }
    if (state === 'FAILED') {
      return {
        status: 'REFUSED',
        reasonCode: 'REJECTED_BY_BILLER',
        message: REFUSAL_MESSAGES.REJECTED_BY_BILLER,
      };
    }
    return { status: 'TIMEOUT' };
  }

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
        signal: AbortSignal.timeout(this.config.timeoutMs),
        redirect: 'manual',
      });
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        payload = undefined;
      }
      return { kind: 'RESPONSE', status: response.status, body: payload };
    } catch (error) {
      return wasNeverSent(error) ? { kind: 'NOT_SENT' } : { kind: 'UNKNOWN' };
    }
  }
}

function requireMsisdn(inputs: BillerInputs): string {
  const msisdn = inputs.msisdn?.trim();
  if (!msisdn) {
    throw new DomainValidationError(
      'TopUpNet needs an Egyptian mobile number',
      'BILLER_INPUT_MISSING',
      { biller: TOPUPNET_CODE, field: 'msisdn' },
    );
  }
  if (!MSISDN_PATTERN.test(msisdn)) {
    throw new DomainValidationError(
      'TopUpNet needs a valid Egyptian mobile number',
      'BILLER_INPUT_INVALID',
      { biller: TOPUPNET_CODE, field: 'msisdn' },
    );
  }
  return msisdn;
}

function toTopUpNetAmount(amount: Money): string {
  if (amount.currency !== 'EGP') {
    throw new DomainValidationError(
      `TopUpNet only accepts EGP, got ${amount.currency}`,
      'BILLER_CURRENCY_NOT_SUPPORTED',
      { biller: TOPUPNET_CODE, currency: amount.currency },
    );
  }
  const text = amount.toFixed(2);
  if (!amount.equals(new Money(text, 'EGP'))) {
    throw new DomainValidationError(
      `TopUpNet cannot take ${amount.amount} EGP: more than 2 decimals`,
      'BILLER_AMOUNT_PRECISION',
      { biller: TOPUPNET_CODE, amount: amount.amount },
    );
  }
  if (amount.isNegative() || amount.isZero()) {
    throw new DomainValidationError(
      'TopUpNet amount must be positive',
      'BILLER_AMOUNT_INVALID',
      { biller: TOPUPNET_CODE, amount: text },
    );
  }
  return text;
}

function errorCode(value: unknown): string | undefined {
  return isRecord(value) && typeof value.code === 'string'
    ? value.code
    : undefined;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function refused(
  reasonCode: keyof typeof REFUSAL_MESSAGES,
): BillerPaymentResult {
  return {
    status: 'REFUSED',
    reasonCode,
    message: REFUSAL_MESSAGES[reasonCode],
  };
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
