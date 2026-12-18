import { z } from 'zod';

const amountField = z
  .string()
  .trim()
  .regex(
    /^(?:\d{1,17}(?:\.\d{1,2})?)$/,
    'Amount must be a positive decimal string with at most 2 decimal places',
  );

const commonPaymentFields = {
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
  amount: amountField.optional(),
  inquiryId: z.string().trim().uuid().optional(),
};

/**
 * Fresh-quote customer payment request (#56). The client supplies the catalog
 * codes and inputs; fees and totals are never accepted from the client.
 * `amount` is required for open-amount services and must be omitted for fixed
 * services. `inquiryId` is an optional correlation id only and does not change
 * the payment intent.
 */
export const createPaymentSchema = z.strictObject(commonPaymentFields);
export type CreatePaymentBody = z.infer<typeof createPaymentSchema>;

/**
 * Agent payment-on-behalf request (#58). Accepts only the pre-associated
 * `customerId` and bill inputs; rejects untrusted `agentId`, wallet ids, and
 * fee/total fields via strict object validation.
 */
export const createAgentPaymentSchema = z.strictObject({
  customerId: z.string().trim().min(1).max(200),
  ...commonPaymentFields,
});
export type CreateAgentPaymentBody = z.infer<typeof createAgentPaymentSchema>;
