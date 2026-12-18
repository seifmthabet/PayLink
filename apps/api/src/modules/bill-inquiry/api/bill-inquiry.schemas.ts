import { z } from 'zod';

/**
 * Request contract for a bill inquiry. Codes match the catalog's stable public
 * keys; customer inputs stay a flat string map so the catalog can validate
 * every field and return all violations together.
 */
export const billInquirySchema = z.strictObject({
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
  amount: z
    .string()
    .trim()
    .regex(
      /^(?:\d{1,17}(?:\.\d{1,2})?)$/,
      'Amount must be a positive decimal string with at most 2 decimal places',
    )
    .optional(),
});
export type BillInquiryBody = z.infer<typeof billInquirySchema>;
