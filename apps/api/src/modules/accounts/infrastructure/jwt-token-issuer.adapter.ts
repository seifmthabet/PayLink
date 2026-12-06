import { Inject, Injectable } from '@nestjs/common';
import { TokenService } from '@nestjs/authentication';
import type { Account } from '../domain/index.js';
import type {
  IssuedAccessToken,
  TokenIssuerPort,
} from '../application/token-issuer.port.js';

/**
 * Issues the app's access token with the claims `JwtAuthProvider` reads
 * (`role`, `email`, `name`). Refresh tokens are disabled in `AppModule`, so
 * this adapter only returns an access token.
 */
@Injectable()
export class JwtTokenIssuerAdapter implements TokenIssuerPort {
  constructor(@Inject(TokenService) private readonly tokens: TokenService) {}

  async issue(account: Account): Promise<IssuedAccessToken> {
    const issued = await this.tokens.issue(account.id, {
      claims: {
        role: account.role,
        ...(account.email ? { email: account.email } : {}),
        ...(account.name ? { name: account.name } : {}),
      },
    });

    return {
      accessToken: issued.accessToken,
      expiresIn: issued.expiresIn,
    };
  }
}
