import { z } from 'zod';
import { VERIFICATION_LEVELS } from '../domain/index.js';

/**
 * Request validation for registration, login and admin verification. Amounts
 * and money rules are deliberately absent: #33 does not enforce limits.
 */

const name = z.string().trim().min(2).max(200);
const phone = z
  .string()
  .regex(/^\+?[1-9][0-9]{6,14}$/, 'Must be a phone number in E.164 format');
const identifier = z.string().trim().min(3).max(64);
const password = z.string().min(8).max(128);

export const registerSchema = z.strictObject({
  name,
  email: z.email(),
  phone,
  identifier,
  password,
});
export type RegisterBody = z.infer<typeof registerSchema>;

export const loginSchema = z.strictObject({
  identifier,
  password: z.string().min(1).max(128),
});
export type LoginBody = z.infer<typeof loginSchema>;

export const verificationSchema = z.strictObject({
  level: z.enum(VERIFICATION_LEVELS),
  reason: z.string().trim().min(1).max(500).optional(),
});
export type VerificationBody = z.infer<typeof verificationSchema>;

/** Account ids are UUID strings for new rows and text for migrated rows. */
export const accountIdSchema = z.string().min(1).max(200);
