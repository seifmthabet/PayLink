import { describe, expect, it } from 'vitest';

import type { WalletHistoryItemView } from '../wallet-ledger/application/wallet-ledger.port.js';
import {
  mapWalletTransactionStatus,
  toWalletTransactionResponse,
} from './wallet-transaction.mapper.js';

const NOW = new Date('2026-12-18T10:00:00.000Z');

function item(
  overrides: Partial<WalletHistoryItemView> = {},
): WalletHistoryItemView {
  return {
    id: 'entry-1',
    transactionId: 'txn-1',
    type: 'top_up',
    amount: '200.00',
    currency: 'EGP',
    direction: 'credit',
    reference: 'topup:key-1',
    description: 'Card wallet top-up',
    paymentReference: null,
    paymentStatus: null,
    entryType: 'TOPUP',
    createdAt: NOW,
    ...overrides,
  };
}

describe('wallet transaction mapper', () => {
  it('maps an incoming top-up as a completed credit with no payment reference', () => {
    const response = toWalletTransactionResponse(item());

    expect(response).toMatchObject({
      direction: 'credit',
      status: 'completed',
      paymentReference: null,
      description: 'Card wallet top-up',
      type: 'top_up',
      amount: '200.00',
      currency: 'EGP',
    });
  });

  it('maps an outgoing payment hold as a debit linked to the payment reference', () => {
    const response = toWalletTransactionResponse(
      item({
        type: 'payment',
        direction: 'debit',
        amount: '100.00',
        reference: 'hold:payment-1',
        description: 'Hold funds for payment',
        paymentReference: 'PL-2026-00000001',
        paymentStatus: 'FUNDS_HELD',
        entryType: 'HOLD',
      }),
    );

    expect(response).toMatchObject({
      direction: 'debit',
      status: 'pending',
      paymentReference: 'PL-2026-00000001',
      description: 'Hold funds for payment',
    });
  });

  it('maps payment lifecycle statuses to pending, completed and failed', () => {
    expect(mapWalletTransactionStatus('INITIATED', 'HOLD')).toBe('pending');
    expect(mapWalletTransactionStatus('FUNDS_HELD', 'HOLD')).toBe('pending');
    expect(mapWalletTransactionStatus('SENT_TO_BILLER', 'HOLD')).toBe('pending');
    expect(mapWalletTransactionStatus('UNKNOWN', 'HOLD')).toBe('pending');
    expect(mapWalletTransactionStatus('COMPLETED', 'CHARGE')).toBe('completed');
    expect(mapWalletTransactionStatus('FAILED', 'HOLD')).toBe('failed');
    expect(mapWalletTransactionStatus('REJECTED', 'HOLD')).toBe('failed');
    expect(mapWalletTransactionStatus(null, 'TOPUP')).toBe('completed');
  });

  it('reports a release or refund after refusal as a completed refund credit', () => {
    const response = toWalletTransactionResponse(
      item({
        id: 'entry-2',
        type: 'refund',
        direction: 'credit',
        amount: '100.00',
        reference: 'release:payment-1',
        description: 'Held funds released',
        paymentReference: 'PL-2026-00000001',
        paymentStatus: 'REFUNDED',
        entryType: 'HOLD_RELEASE',
      }),
    );

    expect(response).toMatchObject({
      direction: 'credit',
      status: 'completed',
      paymentReference: 'PL-2026-00000001',
    });
  });

  it('maps agent commission as a completed credit and never exposes fee as a type', () => {
    const commission = toWalletTransactionResponse(
      item({
        type: 'commission',
        direction: 'credit',
        amount: '2.50',
        description: 'Agent commission',
        entryType: 'COMMISSION',
      }),
    );
    expect(commission).toMatchObject({ direction: 'credit', status: 'completed' });

    const fee = toWalletTransactionResponse(
      item({ type: 'adjustment', entryType: 'FEE_INCOME' }),
    );
    expect(fee.type).toBe('adjustment');
  });

  it('omits internal identifiers, raw reason and persistence fields', () => {
    const response = toWalletTransactionResponse(item());

    expect(Object.keys(response).sort()).toEqual(
      [
        'amount',
        'createdAt',
        'currency',
        'description',
        'direction',
        'id',
        'paymentReference',
        'reference',
        'status',
        'type',
      ].sort(),
    );
    expect(response).not.toHaveProperty('transactionId');
    expect(response).not.toHaveProperty('reason');
    expect(response).not.toHaveProperty('paymentStatus');
    expect(response).not.toHaveProperty('entryType');
  });
});
