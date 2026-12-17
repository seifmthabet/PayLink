import { describe, expect, it } from 'vitest';

import { createAgentPaymentSchema } from './payment-creation.schemas.js';

describe('createAgentPaymentSchema', () => {
  const validPayload = {
    customerId: '11111111-1111-4111-8111-111111111111',
    billerCode: 'ELECTROCO',
    serviceCode: 'postpaid',
    customerInputs: { meterNumber: '10000001' },
  };

  it('accepts valid agent payment input', () => {
    expect(createAgentPaymentSchema.safeParse(validPayload).success).toBe(true);
  });

  it.each([
    'agentId',
    'walletId',
    'payingAccountId',
    'payingWalletId',
    'agentWalletId',
    'amount',
    'fee',
    'total',
    'commission',
  ])('rejects untrusted client field %s', (field) => {
    const parsed = createAgentPaymentSchema.safeParse({
      ...validPayload,
      [field]: 'tampered',
    });
    expect(parsed.success).toBe(false);
  });
});
