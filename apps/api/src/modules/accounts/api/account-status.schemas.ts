import { z } from 'zod';

const reason = z.string().trim().min(1).max(500);

export const blockAccountSchema = z.strictObject({
  reason,
});
export type BlockAccountBody = z.infer<typeof blockAccountSchema>;

export const unblockAccountSchema = z.strictObject({
  reason: reason.optional(),
});
export type UnblockAccountBody = z.infer<typeof unblockAccountSchema>;
