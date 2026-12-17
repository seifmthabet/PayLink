import { XMLParser, XMLValidator } from 'fast-xml-parser';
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
  RefusalReason,
} from '../../application/biller-adapter.types.js';
import type { BillerAdapter } from '../../application/ports/biller-adapter.port.js';
import { readAquaCoConfig, type AquaCoConfig } from './aquaco.config.js';

export const AQUACO_CODE = 'AQUACO';

const REFUSAL_REASON_BY_CODE: ReadonlyMap<string, RefusalReason> = new Map([
  ['AQ-101', 'INVALID_ACCOUNT'],
  ['AQ-102', 'AMOUNT_NOT_ACCEPTED'],
  ['AQ-103', 'BILL_ALREADY_PAID'],
  ['AQ-106', 'ACCOUNT_SUSPENDED'],
]);

const REFUSAL_MESSAGES: Readonly<Record<RefusalReason, string>> = {
  INVALID_ACCOUNT: 'AquaCo does not recognise this account number',
  AMOUNT_NOT_ACCEPTED: 'AquaCo does not accept this amount for the bill',
  BILL_ALREADY_PAID: 'AquaCo says this bill is already paid',
  ACCOUNT_SUSPENDED: 'AquaCo says this account is suspended',
  BILLER_UNAVAILABLE: 'AquaCo could not be reached',
  REJECTED_BY_BILLER: 'AquaCo rejected the request',
};

const BILLER_REASON_CODE_PATTERN = /^[A-Z0-9_-]{1,32}$/;

const NOT_SENT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
});

type AquaCoOperation =
  'GetBillRequest' | 'PayBillRequest' | 'GetPaymentStatusRequest';

type AquaCoResponse =
  'GetBillResponse' | 'PayBillResponse' | 'GetPaymentStatusResponse';

type HttpOutcome =
  | {
      readonly kind: 'RESPONSE';
      readonly status: number;
      readonly body: string;
    }
  | { readonly kind: 'NOT_SENT' }
  | { readonly kind: 'UNKNOWN' };

export class AquaCoAdapter implements BillerAdapter {
  readonly code = AQUACO_CODE;
  readonly capabilities: BillerCapabilities = {
    liveInquiry: true,
    asyncPayments: false,
  };

  constructor(private readonly config: AquaCoConfig = readAquaCoConfig()) {}

  async inquire(request: BillInquiryRequest): Promise<BillInquiryResult> {
    const accountNumber = requireAccountNumber(request.inputs);
    const outcome = await this.send('GetBillRequest', {
      AccountNumber: accountNumber,
    });

    if (outcome.kind !== 'RESPONSE' || outcome.status !== 200) {
      return { status: 'UNAVAILABLE' };
    }

    const response = parseSoapResponse(outcome.body, 'GetBillResponse');
    if (!response) return { status: 'UNAVAILABLE' };

    const resultCode = response.ResultCode;
    if (resultCode === 'AQ-101') return { status: 'NOT_FOUND' };
    if (resultCode !== '0') return { status: 'UNAVAILABLE' };

    const amountDue = readMoney(response.OutstandingAmount);
    if (!amountDue || amountDue.isZero() || amountDue.isNegative()) {
      return { status: 'UNAVAILABLE' };
    }

    return {
      status: 'FOUND',
      amountDue,
      ...(nonEmptyString(response.CustomerName)
        ? { customerName: response.CustomerName.trim() }
        : {}),
      ...(isIsoDate(response.DueDate)
        ? { dueDate: response.DueDate.trim() }
        : {}),
    };
  }

  async pay(request: BillerPaymentRequest): Promise<BillerPaymentResult> {
    const accountNumber = requireAccountNumber(request.inputs);
    const amount = toAquaCoAmount(request.amount);
    const outcome = await this.send('PayBillRequest', {
      Reference: request.reference,
      AccountNumber: accountNumber,
      Amount: amount,
    });

    if (outcome.kind === 'NOT_SENT') return refused('BILLER_UNAVAILABLE');
    if (outcome.kind !== 'RESPONSE') return { status: 'TIMEOUT' };

    if (
      outcome.status >= 500 ||
      outcome.status < 200 ||
      outcome.status >= 300
    ) {
      return outcome.status >= 400 && outcome.status < 500
        ? refused('REJECTED_BY_BILLER')
        : { status: 'TIMEOUT' };
    }

    const response = parseSoapResponse(outcome.body, 'PayBillResponse');
    if (!response) return { status: 'TIMEOUT' };
    if (response.ResultCode !== '0') return refusedForCode(response.ResultCode);

    const billerReference = nonEmptyString(response.AquaReceipt)
      ? response.AquaReceipt.trim()
      : undefined;
    return billerReference
      ? { status: 'PAID', billerReference }
      : { status: 'TIMEOUT' };
  }

  async queryStatus(reference: string): Promise<BillerStatusResult> {
    const outcome = await this.send('GetPaymentStatusRequest', {
      Reference: reference,
    });
    if (outcome.kind !== 'RESPONSE' || outcome.status !== 200) {
      return { status: 'TIMEOUT' };
    }

    const response = parseSoapResponse(
      outcome.body,
      'GetPaymentStatusResponse',
    );
    if (!response) return { status: 'TIMEOUT' };
    if (response.ResultCode === 'AQ-110') return { status: 'NOT_FOUND' };
    if (response.ResultCode !== '0') return refusedForCode(response.ResultCode);

    const billerReference = nonEmptyString(response.AquaReceipt)
      ? response.AquaReceipt.trim()
      : undefined;
    return billerReference
      ? { status: 'PAID', billerReference }
      : { status: 'TIMEOUT' };
  }

  private async send(
    operation: AquaCoOperation,
    fields: Readonly<Record<string, string>>,
  ): Promise<HttpOutcome> {
    const baseUrl = this.config.baseUrl.replace(/\/+$/, '');
    const body = buildSoapRequest(operation, fields);

    try {
      const response = await fetch(`${baseUrl}/ws`, {
        method: 'POST',
        headers: {
          Accept: 'text/xml, application/soap+xml',
          'Content-Type': 'text/xml; charset=utf-8',
        },
        body,
        signal: AbortSignal.timeout(this.config.timeoutMs),
        redirect: 'manual',
      });

      return {
        kind: 'RESPONSE',
        status: response.status,
        body: await response.text(),
      };
    } catch (error) {
      return wasNeverSent(error) ? { kind: 'NOT_SENT' } : { kind: 'UNKNOWN' };
    }
  }
}

function buildSoapRequest(
  operation: AquaCoOperation,
  fields: Readonly<Record<string, string>>,
): string {
  const body = Object.entries(fields)
    .map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`)
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">' +
    `<soap:Body><${operation} xmlns="urn:aquaco:billing:v1">${body}</${operation}></soap:Body></soap:Envelope>`
  );
}

function parseSoapResponse(
  xml: string,
  expectedResponse: AquaCoResponse,
): Record<string, unknown> | undefined {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    return undefined;
  }

  try {
    const parsed = asRecord(parser.parse(xml));
    const envelope = asRecord(parsed?.Envelope);
    const body = asRecord(envelope?.Body);
    return asRecord(body?.[expectedResponse]);
  } catch {
    return undefined;
  }
}

function requireAccountNumber(inputs: BillerInputs): string {
  const accountNumber = inputs.accountNumber?.trim();
  if (!accountNumber) {
    throw new DomainValidationError(
      'AquaCo needs an account number',
      'BILLER_INPUT_MISSING',
      { biller: AQUACO_CODE, field: 'accountNumber' },
    );
  }
  return accountNumber;
}

function toAquaCoAmount(amount: Money): string {
  if (amount.currency !== 'EGP') {
    throw new DomainValidationError(
      `AquaCo only accepts EGP, got ${amount.currency}`,
      'BILLER_CURRENCY_NOT_SUPPORTED',
      { biller: AQUACO_CODE, currency: amount.currency },
    );
  }

  const text = amount.toFixed(2);
  if (!amount.equals(new Money(text, 'EGP'))) {
    throw new DomainValidationError(
      `AquaCo cannot take ${amount.amount} EGP: more than 2 decimals`,
      'BILLER_AMOUNT_PRECISION',
      { biller: AQUACO_CODE, amount: amount.amount },
    );
  }
  return text;
}

function readMoney(value: unknown): Money | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    return new Money(value, 'EGP');
  } catch {
    return undefined;
  }
}

function refusedForCode(code: unknown): BillerPaymentResult {
  const normalizedCode =
    typeof code === 'string' ? code.trim() : undefined;
  const reasonCode =
    normalizedCode === undefined
      ? 'REJECTED_BY_BILLER'
      : (REFUSAL_REASON_BY_CODE.get(normalizedCode) ?? 'REJECTED_BY_BILLER');
  const billerReasonCode =
    normalizedCode !== undefined &&
    BILLER_REASON_CODE_PATTERN.test(normalizedCode)
      ? normalizedCode
      : undefined;
  return refused(reasonCode, billerReasonCode);
}

function refused(
  reasonCode: RefusalReason,
  billerReasonCode?: string,
): BillerPaymentResult {
  return {
    status: 'REFUSED',
    reasonCode,
    message: REFUSAL_MESSAGES[reasonCode],
    ...(billerReasonCode === undefined ? {} : { billerReasonCode }),
  };
}

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!date) return false;

  const year = Number(date[1]);
  const month = Number(date[2]);
  const day = Number(date[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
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
