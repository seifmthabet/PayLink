import type { PaymentFailureCode } from '@repo/contracts';

export interface PaymentFailureDetails {
  readonly failureCode: PaymentFailureCode;
  readonly customerMessage: string;
}

const MESSAGES: Readonly<Record<PaymentFailureCode, string>> = {
  BILLER_REFUSED: 'The biller refused this payment.',
  BILLER_ACCOUNT_NOT_FOUND: 'The biller could not find that customer account.',
  BILLER_AMOUNT_REJECTED: 'The biller rejected the submitted amount.',
  BILLER_ACCOUNT_SUSPENDED: 'That account is suspended at the biller.',
  NOT_FOUND_AT_BILLER: 'No matching record was found at the biller.',
};

const FAILURE_CODE_BY_REFUSAL_REASON: Readonly<
  Record<string, PaymentFailureCode>
> = {
  INVALID_ACCOUNT: 'BILLER_ACCOUNT_NOT_FOUND',
  AMOUNT_NOT_ACCEPTED: 'BILLER_AMOUNT_REJECTED',
  ACCOUNT_SUSPENDED: 'BILLER_ACCOUNT_SUSPENDED',
  BILL_ALREADY_PAID: 'BILLER_REFUSED',
  BILLER_UNAVAILABLE: 'BILLER_REFUSED',
  REJECTED_BY_BILLER: 'BILLER_REFUSED',
};

const FALLBACK_FAILURE_CODE: PaymentFailureCode = 'BILLER_REFUSED';

function isFailureCode(value: string): value is PaymentFailureCode {
  return value in MESSAGES;
}

export function failureDetailsForCode(
  failureCode: PaymentFailureCode | string | null | undefined,
): PaymentFailureDetails {
  if (typeof failureCode !== 'string' || !isFailureCode(failureCode)) {
    return {
      failureCode: FALLBACK_FAILURE_CODE,
      customerMessage: MESSAGES[FALLBACK_FAILURE_CODE],
    };
  }

  return {
    failureCode,
    customerMessage: MESSAGES[failureCode],
  };
}

/**
 * Maps the canonical refusal vocabulary from biller adapters to the OpenAPI
 * failure code and fixed customer message. Unknown values fall back safely;
 * raw biller text is never returned.
 */
export function mapRefusalToFailure(
  reasonCode: string | null | undefined,
): PaymentFailureDetails {
  const normalized =
    typeof reasonCode === 'string' ? reasonCode.trim() : '';
  const failureCode =
    FAILURE_CODE_BY_REFUSAL_REASON[normalized] ?? FALLBACK_FAILURE_CODE;
  return failureDetailsForCode(failureCode);
}

/**
 * Normalizes values coming from callbacks or re-queries, which may already
 * be a failure code or a canonical refusal reason.
 */
export function normalizeFailureDetails(
  value: string | null | undefined,
): PaymentFailureDetails {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (isFailureCode(normalized)) {
    return failureDetailsForCode(normalized);
  }
  return mapRefusalToFailure(normalized);
}
