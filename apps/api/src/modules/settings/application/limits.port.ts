export const LIMITS_PORT = Symbol('LIMITS_PORT');

/**
 * Verification levels that carry limits. Declared as a structural union so
 * this module does not depend on the accounts module; the accounts domain
 * defines the same union.
 */
export type LimitsLevel = 'basic' | 'verified';

export interface Limits {
  /** Maximum amount of one payment, as an exact decimal string. */
  singlePaymentLimit: string;
  /** Maximum total amount per day, as an exact decimal string. */
  dailyLimit: string;
}

/**
 * Outbound port for account limits (FR-1 / FR-2).
 *
 * #33 only reads limits (`GET /v1/auth/me`). Enforcement belongs to #43,
 * #16 and #56; do not reject a payment from this module.
 */
export interface LimitsProvider {
  getLimits(level: LimitsLevel): Limits;
}
