import { z } from 'zod';

export const settingKeySchema = z.string().trim().min(1).max(200);

export const updateSettingSchema = z.strictObject({
  value: z.union([z.string(), z.number(), z.boolean()]),
});

export type UpdateSettingBody = z.infer<typeof updateSettingSchema>;
