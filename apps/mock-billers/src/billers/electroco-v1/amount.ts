/**
 * Amounts on the ElectroCo v1 API are decimal strings in pounds, for example
 * "200.00". Inside the mock they are counted in piasters as a BigInt, so no
 * floating point number is ever involved (N-09).
 */

/** Up to 9 digits of pounds and at most 2 decimals: "5", "5.5", "200.00". */
const AMOUNT_PATTERN = /^(\d{1,9})(?:\.(\d{1,2}))?$/;

/** Returns the amount in piasters, or undefined when it is not a positive decimal string. */
export function parseAmount(raw: unknown): bigint | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }

  const match = AMOUNT_PATTERN.exec(raw);
  if (match === null) {
    return undefined;
  }

  const pounds = BigInt(match[1]!);
  const piasters = BigInt((match[2] ?? '').padEnd(2, '0'));
  const total = pounds * 100n + piasters;

  return total > 0n ? total : undefined;
}

/** 20000n becomes "200.00". */
export function formatAmount(piasters: bigint): string {
  const pounds = piasters / 100n;
  const rest = piasters % 100n;

  return `${pounds}.${rest.toString().padStart(2, '0')}`;
}
