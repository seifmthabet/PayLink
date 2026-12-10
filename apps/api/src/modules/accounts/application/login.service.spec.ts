import { vi } from 'vitest';
import {
  DomainValidationError,
  ForbiddenDomainError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import { Role } from '../../../common/auth/roles.enum.js';
import type { AuditPort } from '../../audit/index.js';
import type { Account } from '../domain/index.js';
import type { AccountRepositoryPort } from './account.repository.port.js';
import { LoginService } from './login.service.js';
import type { PasswordHasherPort } from './password-hasher.port.js';
import type { SecurityAuditLogger } from './security-audit-logger.port.js';
import type { TokenIssuerPort } from './token-issuer.port.js';

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    role: Role.Customer,
    name: 'Ada Lovelace',
    email: 'ada@example.test',
    phone: '+201000000001',
    identifier: 'ada.lovelace',
    passwordHash: '$scrypt$hash',
    status: 'active',
    verificationLevel: 'basic',
    createdAt: new Date('2026-12-09T00:00:00.000Z'),
    updatedAt: new Date('2026-12-09T00:00:00.000Z'),
    ...overrides,
  };
}

describe('LoginService', () => {
  const accounts = {
    insert: vi.fn(),
    findById: vi.fn(),
    findByIdentifier: vi.fn(),
    findByIdForUpdate: vi.fn(),
    updateVerificationLevel: vi.fn(),
  };
  const passwordHasher = {
    hash: vi.fn(),
    verify: vi.fn(),
  };
  const tokenIssuer = {
    issue: vi.fn(),
  };
  const audit = {
    record: vi.fn(),
  };
  const securityLogger = {
    error: vi.fn(),
  };

  let service: LoginService;

  beforeEach(() => {
    vi.resetAllMocks();
    audit.record.mockResolvedValue(undefined);
    service = new LoginService(
      accounts as unknown as AccountRepositoryPort,
      passwordHasher as unknown as PasswordHasherPort,
      tokenIssuer as unknown as TokenIssuerPort,
      audit as unknown as AuditPort,
      securityLogger as unknown as SecurityAuditLogger,
    );
  });

  it('issues a token on valid credentials without recording a failure audit event', async () => {
    const account = makeAccount();
    accounts.findByIdentifier.mockResolvedValue(account);
    passwordHasher.verify.mockResolvedValue(true);
    tokenIssuer.issue.mockResolvedValue({ accessToken: 'jwt', expiresIn: 900 });

    const result = await service.login({
      identifier: 'ada.lovelace',
      password: 'correct-password',
    });

    expect(result.accessToken).toBe('jwt');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('audits wrong-password login failures via independent AuditPort without leaking secrets', async () => {
    const account = makeAccount();
    accounts.findByIdentifier.mockResolvedValue(account);
    passwordHasher.verify.mockResolvedValue(false);

    await expect(
      service.login({ identifier: 'ada.lovelace', password: 'wrong-password' }),
    ).rejects.toBeInstanceOf(UnauthorizedDomainError);

    expect(audit.record).toHaveBeenCalledWith({
      action: 'account.login.failed',
      entityType: 'account',
      entityId: 'acc-1',
      actorId: null,
      actorType: 'SYSTEM',
      reason: 'INVALID_CREDENTIALS',
      details: {
        outcome: 'REJECTED',
        errorCode: 'INVALID_CREDENTIALS',
        accountFound: true,
      },
    });
  });

  it('audits unknown-identifier login failures without recording raw identifier input', async () => {
    accounts.findByIdentifier.mockResolvedValue(null);
    passwordHasher.verify.mockResolvedValue(false);

    await expect(
      service.login({ identifier: 'maybe-a-mistyped-password', password: 'pw' }),
    ).rejects.toBeInstanceOf(UnauthorizedDomainError);

    expect(audit.record).toHaveBeenCalledWith({
      action: 'account.login.failed',
      entityType: 'account',
      entityId: 'unknown',
      actorId: null,
      actorType: 'SYSTEM',
      reason: 'INVALID_CREDENTIALS',
      details: {
        outcome: 'REJECTED',
        errorCode: 'INVALID_CREDENTIALS',
        accountFound: false,
      },
    });
  });

  it('audits blocked-account login rejections', async () => {
    const account = makeAccount({ status: 'blocked' });
    accounts.findByIdentifier.mockResolvedValue(account);
    passwordHasher.verify.mockResolvedValue(true);

    await expect(
      service.login({ identifier: 'ada.lovelace', password: 'correct-password' }),
    ).rejects.toBeInstanceOf(ForbiddenDomainError);

    expect(audit.record).toHaveBeenCalledWith({
      action: 'account.login.failed',
      entityType: 'account',
      entityId: 'acc-1',
      actorId: null,
      actorType: 'SYSTEM',
      reason: 'ACCOUNT_BLOCKED',
      details: {
        outcome: 'REJECTED',
        errorCode: 'ACCOUNT_BLOCKED',
        accountStatus: 'blocked',
      },
    });
  });

  it('still rejects with UnauthorizedDomainError if security audit storage fails', async () => {
    accounts.findByIdentifier.mockResolvedValue(makeAccount());
    passwordHasher.verify.mockResolvedValue(false);
    audit.record.mockRejectedValue(new Error('audit unavailable'));

    await expect(
      service.login({ identifier: 'ada.lovelace', password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedDomainError);

    expect(securityLogger.error).toHaveBeenCalledWith(
      'security.audit.write_failed',
      expect.objectContaining({
        action: 'account.login.failed',
        reason: 'INVALID_CREDENTIALS',
      }),
    );
  });

  it('surfaces DomainValidationError if the audit envelope itself is invalid', async () => {
    accounts.findByIdentifier.mockResolvedValue(makeAccount());
    passwordHasher.verify.mockResolvedValue(false);
    audit.record.mockRejectedValue(
      new DomainValidationError('bad envelope', 'AUDIT_INVALID_ACTION'),
    );

    await expect(
      service.login({ identifier: 'ada.lovelace', password: 'wrong' }),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });
});
