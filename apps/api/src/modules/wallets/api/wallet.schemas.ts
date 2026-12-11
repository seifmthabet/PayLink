import { z } from 'zod';

export const walletPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type WalletPaginationQuery = z.infer<typeof walletPaginationSchema>;

export const topUpSchema = z.strictObject({
  customerId: z.uuid().optional(),
  amount: z
    .string()
    .regex(
      /^\d{1,17}(?:\.\d{1,2})?$/,
      'Must be a decimal with at most 2 decimals',
    ),
  method: z.enum(['card', 'agent_cash']),
  cardToken: z.string().trim().min(1).max(500).optional(),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type TopUpBody = z.infer<typeof topUpSchema>;
