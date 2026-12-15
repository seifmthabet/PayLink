import { describe, expect, it, vi, beforeEach } from 'vitest';

import type { AuthenticatedUser } from '../../../common/auth/authenticated-user.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { DomainValidationError } from '../../../common/errors/domain.error.js';
import type { WalletLedgerService } from '../wallet-ledger/application/wallet-ledger.service.js';
import { WalletController } from './wallet.controller.js';

describe('WalletController', () => {
  const walletLedgerMock = {
    getWallet: vi.fn(),
    getWalletBalances: vi.fn(),
    listHistory: vi.fn(),
    topUpWithCard: vi.fn(),
    topUpWithAgentCash: vi.fn(),
  };
  const controller = new WalletController(
    walletLedgerMock as unknown as WalletLedgerService,
  );

  const customer: AuthenticatedUser = {
    id: '11111111-1111-4111-8111-111111111111',
    role: Role.Customer,
  };
  const agent: AuthenticatedUser = {
    id: '22222222-2222-4222-8222-222222222222',
    role: Role.Agent,
  };

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('processes a simulated card top-up for the authenticated customer', async () => {
    const expected = {
      id: 'topup-1',
      reference: 'topup:card:11111111-1111-4111-8111-111111111111:key-1',
      amount: '150.00',
      method: 'card',
      currency: 'EGP',
      status: 'completed',
      createdAt: new Date('2026-12-15T12:00:00.000Z'),
    };
    walletLedgerMock.topUpWithCard.mockResolvedValue(expected);

    await expect(
      controller.topUp(customer, '  key-1  ', {
        method: 'card',
        amount: '150.00',
        cardToken: 'tok_sim_4242',
      }),
    ).resolves.toEqual(expected);

    expect(walletLedgerMock.topUpWithCard).toHaveBeenCalledWith({
      accountId: customer.id,
      amount: '150.00',
      actorId: customer.id,
      idempotencyKey: 'key-1',
      cardToken: 'tok_sim_4242',
    });
  });

  it('rejects card top-ups targeting another customerId', async () => {
    await expect(
      controller.topUp(customer, 'key-1', {
        method: 'card',
        amount: '50.00',
        customerId: agent.id,
      }),
    ).rejects.toMatchObject({
      constructor: DomainValidationError,
      code: 'TOPUP_CUSTOMER_NOT_ALLOWED_FOR_CARD',
    });
    expect(walletLedgerMock.topUpWithCard).not.toHaveBeenCalled();
  });

  it('requires a valid Idempotency-Key for card top-ups', async () => {
    await expect(
      controller.topUp(customer, undefined, {
        method: 'card',
        amount: '50.00',
      }),
    ).rejects.toMatchObject({ code: 'TOPUP_IDEMPOTENCY_KEY_REQUIRED' });

    await expect(
      controller.topUp(customer, 'x'.repeat(201), {
        method: 'card',
        amount: '50.00',
      }),
    ).rejects.toMatchObject({ code: 'TOPUP_IDEMPOTENCY_KEY_TOO_LONG' });
  });

  it('still requires an agent and customerId for agent_cash top-ups', async () => {
    await expect(
      controller.topUp(customer, 'key-1', {
        method: 'agent_cash',
        amount: '50.00',
        customerId: customer.id,
      }),
    ).rejects.toMatchObject({ code: 'TOPUP_AGENT_REQUIRED' });

    await expect(
      controller.topUp(agent, 'key-1', {
        method: 'agent_cash',
        amount: '50.00',
      }),
    ).rejects.toMatchObject({ code: 'TOPUP_CUSTOMER_REQUIRED' });
  });
});
