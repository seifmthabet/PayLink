import { z } from 'zod';

export const feeIdSchema = z.string().trim().uuid();

const fixedRuleSchema = z.object({
  type: z.literal('fixed'),
  fixedAmount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
});

const percentageRuleSchema = z.object({
  type: z.literal('percentage'),
  percentage: z.number().min(0).max(1),
  minimumFee: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
});

const tieredRuleSchema = z.object({
  type: z.literal('tiered'),
  tiers: z
    .array(
      z.object({
        upTo: z.string().regex(/^\d+(?:\.\d{1,2})?$/).nullable(),
        fee: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
      }),
    )
    .min(1),
});

export const updateFeeRuleSchema = z.discriminatedUnion('type', [
  fixedRuleSchema,
  percentageRuleSchema,
  tieredRuleSchema,
]);

export type UpdateFeeRuleBody = z.infer<typeof updateFeeRuleSchema>;

export const createPromotionSchema = z
  .object({
    billerCode: z.string().trim().min(1).max(50),
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    isActive: z.boolean().optional().default(true),
  })
  .refine((value) => new Date(value.startsAt) < new Date(value.endsAt), {
    message: 'endsAt must be after startsAt',
    path: ['endsAt'],
  });

export type CreatePromotionBody = z.infer<typeof createPromotionSchema>;
