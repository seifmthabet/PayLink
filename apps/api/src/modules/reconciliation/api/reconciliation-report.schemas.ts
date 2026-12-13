import { z } from 'zod';
import { isBusinessDate } from '../domain/business-date.js';

export const businessDateSchema = z
  .string()
  .refine(isBusinessDate, 'businessDate must be a valid calendar date.');

export const reconciliationRunRequestSchema = z
  .object({ businessDate: businessDateSchema })
  .strict();

export type ReconciliationRunRequest = z.infer<
  typeof reconciliationRunRequestSchema
>;
