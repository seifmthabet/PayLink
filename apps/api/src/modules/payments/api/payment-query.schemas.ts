import { z } from 'zod';

/**
 * `payments.payment.reference` is a `varchar(100)`. Trimming happens before
 * lookup so a pasted reference with a trailing newline still resolves.
 */
export const paymentReferenceSchema = z.string().trim().min(1).max(100);
