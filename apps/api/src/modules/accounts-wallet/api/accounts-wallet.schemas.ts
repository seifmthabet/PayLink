import { z } from 'zod';

const moneyAmount = z
  .string()
  .regex(/^\d{1,17}(\.\d{1,2})?$/, 'Must be a decimal with at most 2 decimals');

const tierLimitsSchema = z.strictObject({
  maxTransactionAmount: moneyAmount,
  maxDailyAmount: moneyAmount,
  maxDailyCount: z.number().int().positive().max(2_147_483_647),
});

export const registerAccountSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().max(320).pipe(z.email()),
  phone: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/),
  uniqueIdentifier: z.string().trim().min(3).max(128),
  password: z.string().min(12).max(128),
});
export type RegisterAccountBody = z.infer<typeof registerAccountSchema>;

export const userIdSchema = z.string().trim().min(1).max(200);

export const transactionLimitsSchema = z.strictObject({
  basic: tierLimitsSchema,
  verified: tierLimitsSchema,
});
export type TransactionLimitsBody = z.infer<typeof transactionLimitsSchema>;
