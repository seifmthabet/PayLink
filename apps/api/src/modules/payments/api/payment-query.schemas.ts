import { z } from 'zod';

/**
 * `payments.payment.reference` is a `varchar(100)`. Trimming happens before
 * lookup so a pasted reference with a trailing newline still resolves.
 */
export const paymentReferenceSchema = z.string().trim().min(1).max(100);


const paymentStatus = z.enum([
  'INITIATED',
  'FUNDS_HELD',
  'SENT_TO_BILLER',
  'COMPLETED',
  'REJECTED',
  'FAILED',
  'UNKNOWN',
  'REFUNDED',
]);

export const listPaymentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: paymentStatus.optional(),
});
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuerySchema>;
