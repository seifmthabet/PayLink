import {
  ForbiddenDomainError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import type { AuthResult } from './auth-result.js';
import type { AccountRepositoryPort } from './account.repository.port.js';
import { toAccountView } from './account.view.js';
import type { PasswordHasherPort } from './password-hasher.port.js';
import type { TokenIssuerPort } from './token-issuer.port.js';

export interface LoginInput {
  readonly identifier: string;
  readonly password: string;
}

/**
 * Identifier/password sign-in. An unknown identifier and a wrong password
 * return the same error, and `verify(password, null)` makes the unknown case
 * cost the same as a wrong password.
 */
export class LoginService {
  constructor(
    private readonly accounts: AccountRepositoryPort,
    private readonly passwordHasher: PasswordHasherPort,
    private readonly tokenIssuer: TokenIssuerPort,
  ) {}

  async login(input: LoginInput): Promise<AuthResult> {
    const account = await this.accounts.findByIdentifier(input.identifier);
    const passwordMatches = await this.passwordHasher.verify(
      input.password,
      account?.passwordHash ?? null,
    );

    if (!account || !passwordMatches) {
      throw new UnauthorizedDomainError(
        'Invalid identifier or password.',
        'INVALID_CREDENTIALS',
      );
    }

    if (account.status === 'blocked') {
      throw new ForbiddenDomainError(
        'This account is blocked.',
        'ACCOUNT_BLOCKED',
      );
    }

    const token = await this.tokenIssuer.issue(account);

    return { ...token, tokenType: 'Bearer', user: toAccountView(account) };
  }
}
