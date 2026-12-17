import { z } from 'zod';
import type { ReconciliationDifferenceType } from '../domain/reconciliation-report.js';

export const businessDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'businessDate must match YYYY-MM-DD.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }, 'businessDate must be a valid calendar date.');

export const differenceIdSchema = z.uuid();

const queryDifferenceTypeSchema = z.enum([
  'missing_in_biller',
  'missing_at_biller',
  'missing_in_paylink',
  'amount_mismatch',
  'status_mismatch',
  'MISSING_AT_BILLER',
  'MISSING_IN_PAYLINK',
  'AMOUNT_MISMATCH',
  'STATUS_MISMATCH',
]);

export type QueryDifferenceType = z.infer<typeof queryDifferenceTypeSchema>;

export const listReconciliationItemsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['unreviewed', 'reviewed', 'resolved']).optional(),
  businessDate: businessDateSchema.optional(),
  billerCode: z.string().trim().min(1).max(32).optional(),
  differenceType: queryDifferenceTypeSchema.optional(),
});

export type ListReconciliationItemsQuery = z.infer<
  typeof listReconciliationItemsQuerySchema
>;

export const updateReconciliationItemSchema = z.strictObject({
  status: z.enum(['reviewed', 'resolved']),
  notes: z.string().trim().max(1000).optional(),
});

export type UpdateReconciliationItemBody = z.infer<
  typeof updateReconciliationItemSchema
>;

export function normalizeQueryDifferenceType(
  value: QueryDifferenceType,
): ReconciliationDifferenceType {
  switch (value) {
    case 'missing_in_biller':
    case 'missing_at_biller':
    case 'MISSING_AT_BILLER':
      return 'MISSING_AT_BILLER';
    case 'missing_in_paylink':
    case 'MISSING_IN_PAYLINK':
      return 'MISSING_IN_PAYLINK';
    case 'amount_mismatch':
    case 'AMOUNT_MISMATCH':
      return 'AMOUNT_MISMATCH';
    case 'status_mismatch':
    case 'STATUS_MISMATCH':
      return 'STATUS_MISMATCH';
  }
}
