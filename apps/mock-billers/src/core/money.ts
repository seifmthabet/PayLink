/**
 * Money is stored and calculated as integer piasters, never as a floating
 * point number. These helpers convert at the HTTP edge only.
 */

export class InvalidAmountError extends Error {
  readonly code = 'INVALID_AMOUNT';

  constructor(message: string) {
    super(message);
    this.name = 'InvalidAmountError';
  }
}

/** Up to 12 digits of pounds, so the result is always a safe integer. */
const POUNDS_PATTERN = /^(\d{1,12})(?:\.(\d{1,2}))?$/;

/** `"350.00"` becomes `35000`. Anything that is not a decimal string with at most 2 decimals throws. */
export function parsePounds(value: unknown): number {
  if (typeof value !== 'string') {
    throw new InvalidAmountError(
      'The amount must be a decimal string such as "350.00"',
    );
  }

  const match = POUNDS_PATTERN.exec(value);
  if (match === null) {
    throw new InvalidAmountError(
      `"${value}" is not a decimal amount with at most 2 decimals`,
    );
  }

  const pounds = Number(match[1]);
  const piasters = Number((match[2] ?? '').padEnd(2, '0'));

  return pounds * 100 + piasters;
}

/** `35000` becomes `"350.00"`. */
export function formatPounds(piasters: number): string {
  if (!Number.isSafeInteger(piasters) || piasters < 0) {
    throw new InvalidAmountError(
      `${piasters} is not a non-negative whole number of piasters`,
    );
  }

  const pounds = Math.trunc(piasters / 100);
  const rest = piasters % 100;

  return `${pounds}.${String(rest).padStart(2, '0')}`;
}

/** ElectroCo v2 amounts: a positive safe integer, not a string and not a float. */
export function parsePiasters(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new InvalidAmountError(
      'The amount must be a positive whole number of piasters',
    );
  }

  return value;
}
