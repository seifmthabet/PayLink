import type { PaymentFailureCode } from '@repo/contracts';

export const PAYMENT_FAILURE_CODES: readonly PaymentFailureCode[] = [
  'BILLER_REFUSED',
  'BILLER_ACCOUNT_NOT_FOUND',
  'BILLER_AMOUNT_REJECTED',
  'BILLER_ACCOUNT_SUSPENDED',
  'NOT_FOUND_AT_BILLER',
];

/**
 * OpenAPI shape for a confirmed biller refusal: the hold was released and the
 * payment is REFUNDED. `code` and `payment.failureCode` use the mapped safe
 * failure code; `message` is the fixed customer-facing reason.
 */
export function paymentRefusalResponseSchema(options: {
  includeCommission: boolean;
}): Record<string, unknown> {
  const paymentRequired = [
    'id',
    'reference',
    'billerCode',
    'serviceCode',
    'amount',
    'fee',
    ...(options.includeCommission ? ['commission'] : []),
    'total',
    'currency',
    'status',
    'failureCode',
    'failureReason',
    'billerReference',
  ];

  return {
    type: 'object',
    required: ['code', 'message', 'timestamp', 'payment'],
    properties: {
      code: {
        type: 'string',
        enum: PAYMENT_FAILURE_CODES,
        description: 'Safe mapped failure code (OpenAPI PaymentFailureCode).',
      },
      message: {
        type: 'string',
        description: 'Fixed customer-facing reason for the refusal.',
      },
      timestamp: { type: 'string', format: 'date-time' },
      payment: {
        type: 'object',
        required: paymentRequired,
        properties: {
          id: { type: 'string', format: 'uuid' },
          reference: { type: 'string' },
          billerCode: { type: 'string' },
          serviceCode: { type: 'string' },
          amount: { type: 'string', example: '60.00' },
          fee: { type: 'string', example: '2.50' },
          ...(options.includeCommission
            ? { commission: { type: 'string', example: '0.00' } }
            : {}),
          total: { type: 'string', example: '62.50' },
          currency: { type: 'string', example: 'EGP' },
          status: { type: 'string', enum: ['REFUNDED'] },
          failureCode: {
            type: 'string',
            enum: PAYMENT_FAILURE_CODES,
          },
          failureReason: { type: 'string' },
          billerReference: { type: 'string', nullable: true },
        },
      },
    },
  };
}
