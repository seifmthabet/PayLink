import { describe, expect, it } from 'vitest';

import { toPaymentDetail } from './payment-query.mapper.js';
import type { PaymentDetailView } from '../application/payment-query.port.js';

const NOW = new Date('2026-12-07T10:00:00.000Z');

function view(): PaymentDetailView {
  return {
    id: 'payment-1',
    reference: 'PL-2026-0001',
    customerId: 'customer-1',
    billerId: 'biller-1',
    agentId: 'agent-1',
    agentWalletId: 'wallet-agent-1',
    billAccountRef: '01123456789',
    billerReference: 'ELC-1',
    amount: '100.00',
    fee: '2.50',
    commission: '1.00',
    total: '102.50',
    currency: 'EGP',
    status: 'COMPLETED',
    failureReason: 'That account is suspended at the biller.',
    failureCode: 'BILLER_ACCOUNT_SUSPENDED',
    createdAt: NOW,
    updatedAt: NOW,
    biller: { id: 'biller-1', code: 'ELECTRO', name: 'ElectroCo', isActive: true },
    service: null,
    history: [
      {
        id: null,
        fromStatus: null,
        toStatus: 'INITIATED',
        event: 'PAYMENT_CREATED',
        occurredAt: NOW,
        note: null,
        actorId: null,
        metadata: {},
        persisted: false,
      },
    ],
    ledgerEntries: [
      {
        id: 'entry-1',
        reference: 'capture:payment-1',
        walletId: 'wallet-customer-1',
        accountId: 'customer-1',
        systemKey: null,
        walletType: 'CUSTOMER',
        entryType: 'CHARGE',
        bucket: 'HELD',
        amount: '-102.50',
        direction: 'debit',
        currency: 'EGP',
        description: 'Capture',
        createdAt: NOW,
      },
      {
        id: 'entry-2',
        reference: 'capture:payment-1',
        walletId: 'wallet-platform',
        accountId: null,
        systemKey: 'platform:fee',
        walletType: 'PLATFORM_FEE',
        entryType: 'FEE_INCOME',
        bucket: 'AVAILABLE',
        amount: '1.50',
        direction: 'credit',
        currency: 'EGP',
        description: 'Capture',
        createdAt: NOW,
      },
    ],
    eventPublications: [
      {
        id: 'event-1',
        eventType: 'payment.completed',
        status: 'pending',
        attempts: 3,
        createdAt: NOW,
        publishedAt: null,
        lastPublishError: 'broker offline',
      },
    ],
    notifications: [],
  };
}

describe('toPaymentDetail', () => {
  it('hides support-only and internal fields from a customer', () => {
    const response = toPaymentDetail(view(), {
      role: 'customer',
      accountId: 'customer-1',
    });

    expect(response).not.toHaveProperty('customerId');
    expect(response).not.toHaveProperty('commission');
    expect(response).not.toHaveProperty('agentWalletId');
    expect(response.initiatedBy).toBe('agent');
    expect(response.failureCode).toBe('BILLER_ACCOUNT_SUSPENDED');
    expect(response.failureReason).toBe('That account is suspended at the biller.');
    expect(response.eventPublications[0]?.lastPublishError).toBeNull();
    expect(response.ledgerEntries[0]).not.toHaveProperty('accountId');
    expect(response.ledgerEntries[0]).not.toHaveProperty('systemKey');
  });

  it('shows an agent their commission and agent wallet, not the customer id', () => {
    const response = toPaymentDetail(view(), {
      role: 'agent',
      agentId: 'agent-1',
    });

    expect(response).not.toHaveProperty('customerId');
    expect(response.commission).toBe('1.00');
    expect(response.agentWalletId).toBe('wallet-agent-1');
    expect(response.eventPublications[0]?.lastPublishError).toBeNull();
  });

  it('shows support the full record including the publish error', () => {
    const response = toPaymentDetail(view(), { role: 'support' });

    expect(response).toMatchObject({
      customerId: 'customer-1',
      commission: '1.00',
      agentWalletId: 'wallet-agent-1',
      notifications: [],
      service: null,
    });
    expect(response.eventPublications[0]?.lastPublishError).toBe('broker offline');
    expect(response.ledgerEntries[1]).toMatchObject({
      systemKey: 'platform:fee',
      accountId: null,
    });
  });
});
