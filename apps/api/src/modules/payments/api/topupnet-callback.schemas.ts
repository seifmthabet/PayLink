import { z } from 'zod';

export const topupNetCallbackSchema = z.object({
  event: z.literal('topup.completed'),
  topup_id: z.string().trim().min(1).max(200),
  reference: z.string().trim().min(1).max(100),
  status: z.enum(['SUCCESS', 'FAILED']),
  amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  timestamp: z.iso.datetime({ offset: true }),
  failure_code: z.string().trim().min(1).max(100).optional(),
});

export type TopUpNetCallbackBody = z.infer<typeof topupNetCallbackSchema>;
