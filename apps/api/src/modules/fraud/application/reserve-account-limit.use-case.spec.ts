import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { AccountVerificationPort } from '../../accounts/index.js';
import type {
  FraudSettingsProvider,
  LimitsProvider,
} from '../../settings/index.js';
import type { AccountLimitRepositoryPort } from './reserve-account-limit.use-case.js';
import { ReserveAccountLimitUseCase } from './reserve-account-limit.use-case.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function createHarness(
  overrides: {
    status?: 'active' | 'blocked';
    verificationLevel?: 'basic' | 'verified';
    accountMissing?: boolean;
    allowed?: boolean;
    singlePaymentLimit?: string;
  } = {},
) {
  const accounts: AccountVerificationPort = {
    getVerificationLevel: vi.fn().mockResolvedValue(
      overrides.accountMissing
        ? null
        : {
            accountId: 'account-1',
            verificationLevel: overrides.verificationLevel ?? 'basic',
            status: overrides.status ?? 'active',
          },
    ),
  };
  const settings: FraudSettingsProvider = {
    getFraudSettings: vi.fn().mockResolvedValue({
      basicDailyLimit: '5000.00',
      verifiedDailyLimit: '30000.00',
      minimumPaymentAmount: '5.00',
      maximumPaymentAmount: '10000.00',
    }),
  };
  const limits: LimitsProvider = {
    getLimits: vi.fn().mockReturnValue({
      singlePaymentLimit: overrides.singlePaymentLimit ?? '100000.00',
      dailyLimit:
        overrides.verificationLevel === 'verified' ? '50000.00' : '5000.00',
    }),
  };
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
      ...(overrides.allowed === false
        ? { reason: 'ACCOUNT_LIMIT_EXCEEDED' }
        : {}),
    }),
  };
  const clock: Clock = { now: vi.fn(() => NOW) };

  return {
    useCase: new ReserveAccountLimitUseCase(
      accounts,
      settings,
      limits,
      repository,
      clock,
    ),
    accounts,
    settings,
    limits,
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

  it('rejects amounts above the account verification-level single-payment limit', async () => {
    const harness = createHarness({ singlePaymentLimit: '500.00' });

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '500.01',
      }),
    ).rejects.toMatchObject({ code: 'SINGLE_PAYMENT_LIMIT_EXCEEDED' });
    expect(harness.repository.reserve).not.toHaveBeenCalled();
  });

  it('allows the configured minimum and maximum payment amounts', async () => {
    const harness = createHarness();

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '5.00',
      }),
    ).resolves.toMatchObject({ allowed: true });
    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-2',
        amount: '10000.00',
      }),
    ).resolves.toMatchObject({ allowed: true });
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

  it('rejects requests exceeding the configured daily limit', async () => {
    const harness = createHarness({ allowed: false });

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '100.00',
      }),
    ).rejects.toBeInstanceOf(ConflictDomainError);
  });

  it('throws EntityNotFoundError when the paying account is missing', async () => {
    const harness = createHarness({ accountMissing: true });

    await expect(
      harness.useCase.reserve({
        accountId: 'missing',
        paymentId: 'payment-1',
        amount: '100.00',
      }),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });

  it('rejects invalid or non-positive amounts before calling the repository', async () => {
    const harness = createHarness();

    await expect(
      harness.useCase.reserve({
        accountId: 'account-1',
        paymentId: 'payment-1',
        amount: '0.00',
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(harness.repository.reserve).not.toHaveBeenCalled();
  });

  it('uses the payment transaction for verification and daily usage', async () => {
    const harness = createHarness();
    const transaction = { pgTx: true };

    await harness.useCase.reserve({
      accountId: 'account-1',
      paymentId: 'payment-1',
      amount: '100.00',
      transaction,
    });

    expect(harness.accounts.getVerificationLevel).toHaveBeenCalledWith(
      'account-1',
      { transaction },
    );
    expect(harness.repository.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ transaction }),
    );
  });
});
