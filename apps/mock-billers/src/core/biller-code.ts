export const BILLER_CODES = [
  'ELECTROCO',
  'AQUACO',
  'TOPUPNET',
  'NETCO',
] as const;

export type BillerCode = (typeof BILLER_CODES)[number];

export function isBillerCode(value: unknown): value is BillerCode {
  return (
    typeof value === 'string' &&
    (BILLER_CODES as readonly string[]).includes(value)
  );
}

/** The operations a behavior rule can target (`NULL` in the table means any). */
export const OPERATIONS = ['inquiry', 'pay', 'status', 'settlement'] as const;

export type Operation = (typeof OPERATIONS)[number];

export function isOperation(value: unknown): value is Operation {
  return (
    typeof value === 'string' &&
    (OPERATIONS as readonly string[]).includes(value)
  );
}
