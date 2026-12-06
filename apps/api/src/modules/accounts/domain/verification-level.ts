export const VERIFICATION_LEVELS = ['basic', 'verified'] as const;

export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

export function isVerificationLevel(
  value: unknown,
): value is VerificationLevel {
  return (
    typeof value === 'string' &&
    (VERIFICATION_LEVELS as readonly string[]).includes(value)
  );
}
