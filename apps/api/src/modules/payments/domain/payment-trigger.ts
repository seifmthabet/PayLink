/**
 * Domain events that can drive a payment transition.
 *
 * The names mirror the nine rows of brief section 2.5 exactly, so the
 * transition table can be compared one-to-one with the brief.
 */
export const PaymentTrigger = {
  FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE:
    'FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE',
  FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT:
    'FRAUD_CHECK_FAILED_OR_FUNDS_INSUFFICIENT',
  REQUEST_SENT_TO_BILLER: 'REQUEST_SENT_TO_BILLER',
  BILLER_CONFIRMED: 'BILLER_CONFIRMED',
  BILLER_REFUSED: 'BILLER_REFUSED',
  BILLER_TIMEOUT: 'BILLER_TIMEOUT',
  BILLER_LATER_CONFIRMED: 'BILLER_LATER_CONFIRMED',
  BILLER_LATER_REFUSED_OR_NOT_FOUND:
    'BILLER_LATER_REFUSED_OR_NOT_FOUND',
  HOLD_RELEASED: 'HOLD_RELEASED',
} as const;

export type PaymentTrigger =
  (typeof PaymentTrigger)[keyof typeof PaymentTrigger];

export const PAYMENT_TRIGGERS = Object.values(
  PaymentTrigger,
) as readonly PaymentTrigger[];
