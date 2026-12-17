import { Money, type Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
} from '../../../common/errors/domain.error.js';
import type { AccountVerificationPort } from '../../accounts/index.js';
import type { LimitsProvider } from '../../settings/index.js';
import {
  ReserveAccountLimitUseCase,
  type AccountLimitRepositoryPort,
} from './reserve-account-limit.use-case.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function createHarness(overrides?: {
  verificationLevel?: 'basic' | 'verified' | null;
  limits?: { singlePaymentLimit: string; dailyLimit: string };
  dailyAllowed?: boolean;
}) {
  const accounts: AccountVerificationPort = {
    getVerificationLevel: vi.fn().mockResolvedValue(
      overrides?.verificationLevel === null
        ? null
        : {
            accountId: 'acc-1',
            verificationLevel: overrides?.verificationLevel ?? 'basic',
          },
    ),
  };

  const limits: LimitsProvider = {
    getLimits: vi.fn().mockReturnValue(
      overrides?.limits ?? {
        singlePaymentLimit: '500.00',
        dailyLimit: '1000.00',
      },
    ),
  };

  const dailyAllowed = overrides?.dailyAllowed ?? true;
  const repository: AccountLimitRepositoryPort = {
    reserve: vi.fn().mockResolvedValue({
      allowed: dailyAllowed,
      duplicate: false,
      usage: {
        usedAmount: new Money(dailyAllowed ? '0.00' : '800.00', 'EGP'),
        requestedAmount: new Money('350.00', 'EGP'),
        remainingAmount: new Money(dailyAllowed ? '1000.00' : '200.00', 'EGP'),
        maximumAmount: new Money('1000.00', 'EGP'),
      },
      ...(dailyAllowed ? {} : { reason: 'ACCOUNT_LIMIT_EXCEEDED' }),
    }),
    finalize: vi.fn().mockResolvedValue(undefined),
    release: vi.fn().mockResolvedValue(undefined),
  };

  const clock: Clock = { now: () => NOW };

  return {
    useCase: new ReserveAccountLimitUseCase(accounts, limits, repository, clock),
    accounts,
    limits,
    repository,
  };
}

describe('ReserveAccountLimitUseCase', () => {
  it('enforces singlePaymentLimit before reserving daily limit and forwards tx options', async () => {
    const { useCase, repository } = createHarness({
      limits: { singlePaymentLimit: '500.00', dailyLimit: '1000.00' },
    });

    const tx = { pgTx: true };
    const decision = await useCase.reserve(
      { accountId: 'acc-1', paymentId: 'pay-1', amount: '500.00' },
      { transaction: tx },
    );

    expect(decision.allowed).toBe(true);
    expect(repository.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'acc-1',
        paymentId: 'pay-1',
        requestedAmount: new Money('500.00', 'EGP'),
        maximumAmount: new Money('1000.00', 'EGP'),
        accountType: 'basic',
        now: NOW,
      }),
      { transaction: tx },
    );
  });

  it('rejects requests exceeding singlePaymentLimit without calling repository.reserve', async () => {
    const { useCase, repository } = createHarness({
      limits: { singlePaymentLimit: '500.00', dailyLimit: '5000.00' },
    });

    await expect(
      useCase.reserve({ accountId: 'acc-1', paymentId: 'pay-1', amount: '500.01' }),
    ).rejects.toMatchObject({
      code: 'SINGLE_PAYMENT_LIMIT_EXCEEDED',
      kind: 'VALIDATION',
    });
    expect(repository.reserve).not.toHaveBeenCalled();
  });

  it('rejects requests exceeding dailyLimit with ACCOUNT_LIMIT_EXCEEDED', async () => {
    const { useCase } = createHarness({ dailyAllowed: false });

    await expect(
      useCase.reserve({ accountId: 'acc-1', paymentId: 'pay-1', amount: '350.00' }),
    ).rejects.toBeInstanceOf(ConflictDomainError);
  });

  it('throws EntityNotFoundError when paying account is missing', async () => {
    const { useCase } = createHarness({ verificationLevel: null });

    await expect(
      useCase.reserve({ accountId: 'missing', paymentId: 'pay-1', amount: '100.00' }),
    ).rejects.toBeInstanceOf(EntityNotFoundError);
  });

  it('rejects invalid or non-positive amounts before calling repository', async () => {
    const { useCase, repository } = createHarness();

    await expect(
      useCase.reserve({ accountId: 'acc-1', paymentId: 'pay-1', amount: '0.00' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
    expect(repository.reserve).not.toHaveBeenCalled();
  });

  it('forwards finalize and release with transaction options', async () => {
    const { useCase, repository } = createHarness();
    const tx = { pgTx: true };

    await useCase.finalize(
      { accountId: 'acc-1', paymentId: 'pay-1', amount: '350.00' },
      { transaction: tx, ignoreMissing: true },
    );
    await useCase.release(
      {
        accountId: 'acc-1',
        paymentId: 'pay-1',
        amount: '350.00',
        reason: 'failed',
      },
      { transaction: tx, ignoreMissing: true },
    );

    expect(repository.finalize).toHaveBeenCalledWith(
      { accountId: 'acc-1', paymentId: 'pay-1', amount: '350.00' },
      { transaction: tx, ignoreMissing: true },
    );
    expect(repository.release).toHaveBeenCalledWith(
      {
        accountId: 'acc-1',
        paymentId: 'pay-1',
        amount: '350.00',
        reason: 'failed',
      },
      { transaction: tx, ignoreMissing: true },
    );
  });
});
