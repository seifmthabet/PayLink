import { describe, expect, it, vi } from 'vitest';

import { Role } from '../../../common/auth/roles.enum.js';
import type { Account } from '../domain/index.js';
import type { AccountRepositoryPort } from './account.repository.port.js';
import type { AccountTransactionPort } from './account-transaction.port.js';
import { UpdateAccountStatusService } from './update-account-status.service.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function account(status: 'active' | 'blocked'): Account {
  return {
    id: 'account-1',
    role: Role.Customer,
    name: 'Customer',
    email: 'customer@example.test',
    phone: '+201000000001',
    identifier: 'customer-1',
    passwordHash: null,
    status,
    verificationLevel: 'basic',
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function createHarness(status: 'active' | 'blocked' = 'active') {
  let current = account(status);
  const accounts: AccountRepositoryPort = {
    insert: vi.fn(),
    findById: vi.fn(async () => current),
    findByIdentifier: vi.fn(async () => null),
    findByIdForUpdate: vi.fn(async () => current),
    updateVerificationLevel: vi.fn(),
    updateStatus: vi.fn(async (_id, next) => {
      current = { ...current, status: next, updatedAt: NOW };
      return current;
    }),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const transactions: AccountTransactionPort = {
    run: vi.fn(async (work) =>
      work({
        accounts,
        walletProvisioning: {
          createWalletForAccount: vi.fn(),
        },
        audit,
      }),
    ),
  };
  return {
    service: new UpdateAccountStatusService(transactions),
    accounts,
    audit,
  };
}

describe('UpdateAccountStatusService', () => {
  it('blocks an account and writes the support actor audit event', async () => {
    const harness = createHarness();

    await expect(
      harness.service.update({
        accountId: 'account-1',
        status: 'blocked',
        actorId: 'support-1',
        reason: 'Suspicious activity',
      }),
    ).resolves.toMatchObject({ status: 'blocked' });

    expect(harness.accounts.updateStatus).toHaveBeenCalledWith(
      'account-1',
      'blocked',
    );
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCOUNT_BLOCKED',
        entityId: 'account-1',
        actorId: 'support-1',
        actorType: 'USER',
        reason: 'Suspicious activity',
      }),
    );
  });

  it('unblocks an account and preserves verification level', async () => {
    const harness = createHarness('blocked');

    await expect(
      harness.service.update({
        accountId: 'account-1',
        status: 'active',
        actorId: 'support-1',
      }),
    ).resolves.toMatchObject({
      status: 'active',
      verificationLevel: 'basic',
    });
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'ACCOUNT_UNBLOCKED',
        reason: null,
      }),
    );
  });

  it('does not create duplicate audit events for a repeated state', async () => {
    const harness = createHarness('blocked');

    await harness.service.update({
      accountId: 'account-1',
      status: 'blocked',
      actorId: 'support-1',
      reason: 'Already blocked',
    });

    expect(harness.accounts.updateStatus).not.toHaveBeenCalled();
    expect(harness.audit.record).not.toHaveBeenCalled();
  });
});
