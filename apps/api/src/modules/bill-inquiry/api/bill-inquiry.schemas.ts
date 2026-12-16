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
      'Uppercase letters, digits and _ only, for example ELECTROCO',
    ),
  serviceCode: z
    .string()
    .trim()
    .regex(
      /^[a-z][a-z0-9_]{1,49}$/,
      'Lowercase letters, digits and _ only, for example postpaid',
    ),
  customerInputs: z
    .record(z.string().min(1).max(50), z.string())
    .refine(
      (value) => Object.keys(value).length <= 50,
      'At most 50 input fields are allowed',
    ),
});
export type BillInquiryBody = z.infer<typeof billInquirySchema>;
