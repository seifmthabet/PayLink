import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';

import type { AccountVerificationPort } from '../../accounts/index.js';
import type { FraudSettingsProvider } from '../../settings/index.js';
import type { AccountLimitRepositoryPort } from './reserve-account-limit.use-case.js';
import { ReserveAccountLimitUseCase } from './reserve-account-limit.use-case.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function createHarness(
  overrides: {
    status?: 'active' | 'blocked';
    verificationLevel?: 'basic' | 'verified';
    allowed?: boolean;
  } = {},
) {
  const accounts = {
    getVerificationLevel: vi.fn().mockResolvedValue({
      accountId: 'account-1',
      verificationLevel: overrides.verificationLevel ?? 'basic',
      status: overrides.status ?? 'active',
    }),
  } as unknown as AccountVerificationPort;
  const settings = {
    getFraudSettings: vi.fn().mockResolvedValue({
      basicDailyLimit: '5000.00',
      verifiedDailyLimit: '30000.00',
      minimumPaymentAmount: '5.00',
      maximumPaymentAmount: '10000.00',
    }),
  } as unknown as FraudSettingsProvider;
  const repository: AccountLimitRepositoryPort = {
    reserve: vi.fn().mockResolvedValue({
      allowed: overrides.allowed ?? true,
      duplicate: false,
      usage: {
        usedAmount: new Money('0.00', 'EGP'),
        requestedAmount: new Money('100.00', 'EGP'),
        remainingAmount: new Money('5000.00', 'EGP'),
        maximumAmount: new Money('5000.00', 'EGP'),
      },
      ...(overrides.allowed === false ? { reason: 'ACCOUNT_LIMIT_EXCEEDED' } : {}),
    }),
  };
  const clock: Clock = { now: vi.fn(() => NOW) };
  return {
    useCase: new ReserveAccountLimitUseCase(
      accounts,
      settings,
      repository,
      clock,
    ),
    accounts,
    settings,
    repository,
  };
}

describe('ReserveAccountLimitUseCase', () => {
  it('rejects blocked accounts before checking the limit', async () => {
    const harness = createHarness({ status: 'blocked' });

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '100.00',
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_BLOCKED' });
    expect(harness.settings.getFraudSettings).not.toHaveBeenCalled();
  });

  it.each([
    ['4.99', 'PAYMENT_AMOUNT_BELOW_MINIMUM'],
    ['10000.01', 'PAYMENT_AMOUNT_ABOVE_MAXIMUM'],
  ])('rejects payment amount %s', async (amount, code) => {
    const harness = createHarness();

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount,
      }),
    ).rejects.toMatchObject({ code });
    expect(harness.repository.reserve).not.toHaveBeenCalled();
  });

  it('allows exactly 5.00 and exactly 10000.00', async () => {
    const harness = createHarness();

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '5.00',
      }),
    ).resolves.toBeDefined();
    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-2',
        amount: '10000.00',
      }),
    ).resolves.toBeDefined();
  });

  it('uses the verified daily limit from settings', async () => {
    const harness = createHarness({ verificationLevel: 'verified' });

    await harness.useCase.reserve({
      accountId: 'account-1',
      paymentId: 'payment-1',
      amount: '100.00',
    });

    expect(harness.repository.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        accountType: 'verified',
        maximumAmount: expect.objectContaining({ amount: '30000' }),
      }),
    );
  });
});
