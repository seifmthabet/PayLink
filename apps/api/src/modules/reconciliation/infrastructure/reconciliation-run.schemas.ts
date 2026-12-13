import { z } from 'zod';
import { isBusinessDate } from '../domain/business-date.js';

const businessDateSchema = z
  .string()
  .refine(isBusinessDate, 'businessDate must be a valid calendar date.');

export const reconciliationRunRequestedSchema = z.discriminatedUnion(
  'initiatedBy',
  [
    z
      .object({
        businessDate: businessDateSchema,
        initiatedBy: z.literal('SCHEDULED'),
      })
      .strict(),
    z
      .object({
        businessDate: businessDateSchema,
        initiatedBy: z.literal('ADMIN'),
        actorId: z.string().trim().min(1),
      })
      .strict(),
  ],
);
