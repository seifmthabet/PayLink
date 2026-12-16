import { z } from 'zod';
import {
  BILLER_PROTOCOLS,
  SERVICE_CATEGORIES,
} from '../application/catalog.types.js';

/**
 * Request validation for the admin catalog API.
 * `strictObject` rejects unknown keys, so a typo like "minAmout" is a 400, not silently ignored.
 */

const nothingToUpdate = 'Nothing to update';

/** Money is a string ("5.00"), never a JavaScript number. Up to 17 digits and 2 decimals = numeric(19,2). */
const amount = z
  .string()
  .regex(
    /^\d{1,17}(\.\d{1,2})?$/,
    'Must be a decimal with at most 2 decimals, for example "5.00"',
  );

/** Exact comparison without floating point: "5.5" becomes 550n. */
function toCents(value: string): bigint {
  const [whole = '0', fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

const validRegex = z
  .string()
  .min(1)
  .max(500)
  .refine((source) => {
    try {
      return Boolean(new RegExp(source));
    } catch {
      return false;
    }
  }, 'Must be a valid regular expression');

const name = z.string().trim().min(1).max(200);
const optionalReason = z.string().trim().min(1).max(500).optional();

export const idSchema = z.uuid();

/** Public biller codes share the admin create rule. */
export const billerCodeSchema = z
  .string()
  .regex(
    /^[A-Z][A-Z0-9_]{1,49}$/,
    'Uppercase letters, digits and _ only, for example POWERCO',
  );

/** Stable public service code, immutable after creation. */
export const serviceCodeSchema = z
  .string()
  .regex(
    /^[a-z][a-z0-9_]{1,49}$/,
    'Lowercase letters, digits and _ only, for example prepaid',
  );

// ---- Billers ----

export const createBillerSchema = z.strictObject({
  code: billerCodeSchema,
  name,
  protocol: z.enum(BILLER_PROTOCOLS),
  reason: optionalReason,
});
export type CreateBillerBody = z.infer<typeof createBillerSchema>;

export const updateBillerSchema = z
  .strictObject({ name, isActive: z.boolean(), reason: optionalReason })
  .partial()
  .refine(
    (v) => v.name !== undefined || v.isActive !== undefined,
    nothingToUpdate,
  );
export type UpdateBillerBody = z.infer<typeof updateBillerSchema>;

// ---- Input fields ----

export const createInputFieldSchema = z.strictObject({
  name: z
    .string()
    .regex(
      /^[a-z][a-zA-Z0-9_]{0,49}$/,
      'Start with a lowercase letter; letters, digits and _ only (max 50)',
    ),
  label: z.string().trim().min(1).max(200),
  validationRegex: validRegex,
  isRequired: z.boolean().default(true),
  reason: optionalReason,
});
export type CreateInputFieldBody = z.infer<typeof createInputFieldSchema>;

export const updateInputFieldSchema = z
  .strictObject({
    label: z.string().trim().min(1).max(200),
    validationRegex: validRegex,
    isRequired: z.boolean(),
    isActive: z.boolean(),
    reason: optionalReason,
  })
  .partial()
  .refine(
    (v) =>
      v.label !== undefined ||
      v.validationRegex !== undefined ||
      v.isRequired !== undefined ||
      v.isActive !== undefined,
    nothingToUpdate,
  );
export type UpdateInputFieldBody = z.infer<typeof updateInputFieldSchema>;

// ---- Services ----

const serviceShape = {
  name,
  category: z.enum(SERVICE_CATEGORIES),
  minAmount: amount,
  maxAmount: amount,
};

export const createServiceSchema = z
  .strictObject({
    code: serviceCodeSchema,
    ...serviceShape,
    inputFields: z.array(createInputFieldSchema).max(20).default([]),
    reason: optionalReason,
  })
  .refine(
    (v) =>
      toCents(v.minAmount) > 0n && toCents(v.minAmount) <= toCents(v.maxAmount),
    {
      message: 'minAmount must be above 0 and must not exceed maxAmount',
      path: ['minAmount'],
    },
  )
  .refine(
    (v) =>
      new Set(v.inputFields.map((field) => field.name)).size ===
      v.inputFields.length,
    { message: 'Input field names must be unique', path: ['inputFields'] },
  );
export type CreateServiceBody = z.infer<typeof createServiceSchema>;

export const updateServiceSchema = z
  .strictObject({ ...serviceShape, isActive: z.boolean(), reason: optionalReason })
  .partial()
  .refine(
    (v) =>
      v.name !== undefined ||
      v.category !== undefined ||
      v.minAmount !== undefined ||
      v.maxAmount !== undefined ||
      v.isActive !== undefined,
    nothingToUpdate,
  )
  .refine(
    // If only one of the two limits is sent, the database CHECK constraint decides (422).
    (v) =>
      v.minAmount === undefined ||
      v.maxAmount === undefined ||
      toCents(v.minAmount) <= toCents(v.maxAmount),
    {
      message: 'minAmount must not exceed maxAmount',
      path: ['minAmount'],
    },
  );
export type UpdateServiceBody = z.infer<typeof updateServiceSchema>;
