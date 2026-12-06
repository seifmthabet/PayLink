import { registerAs } from '@nestjs/config';

export interface LimitValues {
  /** Maximum amount of one payment, as an exact decimal string. */
  singlePaymentLimit: string;
  /** Maximum total amount a customer may spend per day, exact decimal string. */
  dailyLimit: string;
}

export interface LimitsConfig {
  basic: LimitValues;
  verified: LimitValues;
}

/**
 * TEMPORARY (#37): these values are typed config with environment overrides
 * until the runtime-editable settings module lands. Replace them with the
 * DB-backed implementation in #37; do not grow business rules here.
 */
export const limitsConfig = registerAs(
  'limits',
  (): LimitsConfig => ({
    basic: {
      singlePaymentLimit:
        process.env.LIMITS_BASIC_SINGLE_PAYMENT ?? '5000.00',
      dailyLimit: process.env.LIMITS_BASIC_DAILY ?? '20000.00',
    },
    verified: {
      singlePaymentLimit:
        process.env.LIMITS_VERIFIED_SINGLE_PAYMENT ?? '50000.00',
      dailyLimit: process.env.LIMITS_VERIFIED_DAILY ?? '200000.00',
    },
  }),
);
