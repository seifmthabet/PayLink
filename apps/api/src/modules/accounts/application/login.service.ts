import {
  DomainValidationError,
  ForbiddenDomainError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import type { AuditPort } from '../../audit/index.js';
import type { AuthResult } from './auth-result.js';
import type { AccountRepositoryPort } from './account.repository.port.js';
import { toAccountView } from './account.view.js';
import type { PasswordHasherPort } from './password-hasher.port.js';
import type { SecurityAuditLogger } from './security-audit-logger.port.js';
import type { TokenIssuerPort } from './token-issuer.port.js';

export interface LoginInput {
  readonly identifier: string;
  readonly password: string;
}

/**
 * Identifier/password sign-in. An unknown identifier and a wrong password
 * return the same error, and `verify(password, null)` makes the unknown case
 * cost the same as a wrong password.
 *
 * Failed login attempts are recorded through the independent `AUDIT_PORT`
 * (outside any rolled-back transaction) so security events persist even when
 * the request is rejected with 401 or 403.
 */
export class LoginService {
  constructor(
    private readonly accounts: AccountRepositoryPort,
    private readonly passwordHasher: PasswordHasherPort,
    private readonly tokenIssuer: TokenIssuerPort,
    private readonly audit?: AuditPort,
    private readonly securityLogger?: SecurityAuditLogger,
  ) {}

  async login(input: LoginInput): Promise<AuthResult> {
    const account = await this.accounts.findByIdentifier(input.identifier);
    const passwordMatches = await this.passwordHasher.verify(
      input.password,
      account?.passwordHash ?? null,
    );

    if (!account || !passwordMatches) {
      await this.recordSecurityFailure({
        entityId: account ? account.id : 'unknown',
        reason: 'INVALID_CREDENTIALS',
        details: {
          outcome: 'REJECTED',
          errorCode: 'INVALID_CREDENTIALS',
          accountFound: account !== null,
        },
      });
      throw new UnauthorizedDomainError(
        'Invalid identifier or password.',
        'INVALID_CREDENTIALS',
      );
    }

    if (account.status === 'blocked') {
      await this.recordSecurityFailure({
        entityId: account.id,
        reason: 'ACCOUNT_BLOCKED',
        details: {
          outcome: 'REJECTED',
          errorCode: 'ACCOUNT_BLOCKED',
          accountStatus: account.status,
        },
      });
      throw new ForbiddenDomainError(
        'This account is blocked.',
        'ACCOUNT_BLOCKED',
      );
    }

    const token = await this.tokenIssuer.issue(account);

    return { ...token, tokenType: 'Bearer', user: toAccountView(account) };
  }

  private async recordSecurityFailure(input: {
    entityId: string;
    reason: string;
    details: Record<string, unknown>;
  }): Promise<void> {
    if (!this.audit) {
      return;
    }

    try {
      await this.audit.record({
        action: 'account.login.failed',
        entityType: 'account',
        entityId: input.entityId,
        actorId: null,
        actorType: 'SYSTEM',
        reason: input.reason,
        details: input.details,
      });
    } catch (error) {
      if (error instanceof DomainValidationError) {
        throw error;
      }
      this.securityLogger?.error('security.audit.write_failed', {
        action: 'account.login.failed',
        entityId: input.entityId,
        reason: input.reason,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
