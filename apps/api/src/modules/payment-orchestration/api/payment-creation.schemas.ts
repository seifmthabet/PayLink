import { z } from 'zod';

/**
 * Fresh-quote customer payment request (#56). The client supplies the catalog
 * codes and inputs; amounts are never accepted from the client. `inquiryId`
 * is an optional correlation id only and does not change the payment intent.
 */
export const createPaymentSchema = z.strictObject({
  billerCode: z
    .string()
    .trim()
    .regex(
      /^[A-Z][A-Z0-9_]{1,49}$/,
      'Uppercase letters, digits and _ only',
    ),
  serviceCode: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{1,49}$/,
      'Lowercase letters, digits and _ only',
    ),
  customerInputs: z
    .record(z.string().min(1).max(50), z.string())
    .refine(
      (value) => Object.keys(value).length <= 50,
      'At most 50 input fields are allowed',
    ),
  inquiryId: z.string().trim().uuid().optional(),
});
export type CreatePaymentBody = z.infer<typeof createPaymentSchema>;

/**
 * Agent payment-on-behalf request (#58). Accepts only the pre-associated
 * `customerId` and bill inputs; rejects untrusted `agentId`, wallet ids, and
 * monetary fields via strict object validation.
 */
export const createAgentPaymentSchema = z.strictObject({
  customerId: z.string().trim().min(1).max(200),
  billerCode: z
    .string()
    .trim()
    .regex(
      /^[A-Z][A-Z0-9_]{1,49}$/,
      'Uppercase letters, digits and _ only',
    ),
  serviceCode: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{1,49}$/,
      'Lowercase letters, digits and _ only',
    ),
  customerInputs: z
    .record(z.string().min(1).max(50), z.string())
    .refine(
      (value) => Object.keys(value).length <= 50,
      'At most 50 input fields are allowed',
    ),
  inquiryId: z.string().trim().uuid().optional(),
});
export type CreateAgentPaymentBody = z.infer<typeof createAgentPaymentSchema>;
