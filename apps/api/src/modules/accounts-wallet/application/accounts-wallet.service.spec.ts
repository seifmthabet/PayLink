import { vi } from 'vitest';
import {
  ForbiddenDomainError,
  DomainValidationError,
} from '../../../common/errors/domain.error.js';
import type {
  AccountsWalletPort,
  PasswordHasherPort,
} from './accounts-wallet.port.js';
import { AccountsWalletService } from './accounts-wallet.service.js';

describe('AccountsWalletService', () => {
  const repository = {
    register: vi.fn<AccountsWalletPort['register']>(),
    resolve: vi.fn<AccountsWalletPort['resolve']>(),
    upgradeVerification: vi.fn<AccountsWalletPort['upgradeVerification']>(),
    getTransactionLimits: vi.fn<AccountsWalletPort['getTransactionLimits']>(),
    setTransactionLimits: vi.fn<AccountsWalletPort['setTransactionLimits']>(),
    reservePaymentLimit: vi.fn<AccountsWalletPort['reservePaymentLimit']>(),
    updatePaymentStatus: vi.fn<AccountsWalletPort['updatePaymentStatus']>(),
  } satisfies AccountsWalletPort;
  const hashPassword = vi.fn<PasswordHasherPort['hash']>();
  const passwordHasher: PasswordHasherPort = { hash: hashPassword };
  let service: AccountsWalletService;

  beforeEach(() => {
    vi.resetAllMocks();
    service = new AccountsWalletService(repository, passwordHasher);
    hashPassword.mockResolvedValue('hashed-password');
  });

  it('hashes the password and sends only server-assigned account defaults', async () => {
    repository.register.mockResolvedValue({
      id: 'user-id',
      name: 'New User',
      email: 'user@example.test',
      phone: '+201234567890',
      role: 'customer',
      verificationStatus: 'BASIC',
      walletId: 'wallet-id',
      createdAt: new Date(0),
    });

    await service.register({
      fullName: ' New User ',
      email: 'USER@example.test ',
      phone: ' +201234567890 ',
      uniqueIdentifier: ' ID-123 ',
      password: 'a long password',
    });

    expect(hashPassword.mock.calls[0]?.[0]).toBe('a long password');
    expect(repository.register.mock.calls[0]?.[0]).toMatchObject({
      name: 'New User',
      email: 'user@example.test',
      phone: '+201234567890',
      uniqueIdentifier: 'ID-123',
      passwordHash: 'hashed-password',
    });
    expect(repository.register.mock.calls[0]?.[0]).not.toHaveProperty('role');
    expect(repository.register.mock.calls[0]?.[0]).not.toHaveProperty(
      'verificationStatus',
    );
  });

  it('prevents an administrator from upgrading their own verification status', async () => {
    await expect(
      service.upgradeVerification('admin-id', 'admin-id'),
    ).rejects.toBeInstanceOf(ForbiddenDomainError);

    expect(repository.upgradeVerification).not.toHaveBeenCalled();
  });

  it('rejects invalid monetary limit values instead of rounding them', async () => {
    expect(() =>
      service.setTransactionLimits(
        {
          basic: {
            maxTransactionAmount: '0.001',
            maxDailyAmount: '1.00',
            maxDailyCount: 1,
          },
          verified: {
            maxTransactionAmount: '1.00',
            maxDailyAmount: '1.00',
            maxDailyCount: 1,
          },
        },
        'admin-id',
      ),
    ).toThrow(DomainValidationError);

    expect(repository.setTransactionLimits).not.toHaveBeenCalled();
  });

  it('normalizes payment amounts as exact decimal strings', async () => {
    repository.reservePaymentLimit.mockResolvedValue({
      id: 'reservation-id',
      userId: 'user-id',
      reference: 'payment-1',
      amount: '0.30',
      status: 'INITIATED',
      createdAt: new Date(0),
    });

    await service.reservePaymentLimit({
      userId: 'user-id',
      reference: ' payment-1 ',
      amount: '0.3',
    });

    expect(repository.reservePaymentLimit).toHaveBeenCalledWith({
      userId: 'user-id',
      reference: 'payment-1',
      amount: '0.30',
    });
  });
});
