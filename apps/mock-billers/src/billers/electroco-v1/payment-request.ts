import { parseAmount } from './amount.js';
import type { PaymentInput } from './store.js';

export type ParsedPayment =
  | { readonly ok: true; readonly value: PaymentInput }
  | { readonly ok: false; readonly errors: string[] };

const REFERENCE_PATTERN = /^[A-Za-z0-9_.:-]{1,100}$/;
const METER_PATTERN = /^[A-Za-z0-9-]{1,32}$/;

/**
 * Checks the body of `POST /v1/payments`:
 *
 *   { "reference": "PL-1001", "meterNumber": "12345678", "amount": "200.00" }
 *
 * The amount must be a decimal string with at most 2 decimals, never a JSON
 * number, so no precision is lost on the way. Other fields (such as `billRef`)
 * are ignored. A meter the biller does not know is not an error here: it is a
 * refusal, decided by the biller.
 */
export function parsePaymentRequest(body: unknown): ParsedPayment {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, errors: ['The body must be a JSON object'] };
  }

  const { reference, meterNumber, amount } = body as Record<string, unknown>;
  const errors: string[] = [];

  if (typeof reference !== 'string' || !REFERENCE_PATTERN.test(reference)) {
    errors.push('reference must be 1 to 100 letters, digits, dots, dashes, colons or underscores');
  }

  if (typeof meterNumber !== 'string' || !METER_PATTERN.test(meterNumber)) {
    errors.push('meterNumber must be 1 to 32 letters, digits or dashes');
  }

  const piasters = parseAmount(amount);
  if (piasters === undefined) {
    errors.push('amount must be a positive decimal string with at most 2 decimals, like "200.00"');
  }

  if (errors.length > 0 || piasters === undefined) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      reference: reference as string,
      meterNumber: meterNumber as string,
      amount: piasters,
    },
  };
}
