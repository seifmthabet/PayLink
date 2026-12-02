import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from '@nestjs/authentication';
import {
  AUTHENTICATED_USER_RESOLVER,
  type AuthenticatedUser,
  type AuthenticatedUserResolver,
} from './auth.types.js';
import { isRole } from './roles.enum.js';

/**
 * Verifies Bearer JWT access tokens using `AuthenticationModule`'s `accessToken`
 * configuration and resolves the authenticated user principal.
 */
@Injectable()
export class JwtAuthProvider extends JwtBearerProvider<AuthenticatedUser> {
  constructor(
    registry: AuthenticationRegistry,
    @Optional()
    @Inject(AUTHENTICATED_USER_RESOLVER)
    private readonly userResolver?: AuthenticatedUserResolver,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  protected async validate(
    claims: JwtClaims,
  ): Promise<AuthenticatedUser | null> {
    if (this.userResolver) {
      return this.userResolver.resolve(claims);
    }

    if (typeof claims.sub !== 'string') {
      return null;
    }

    const userId = claims.sub.trim();
    if (userId.length === 0) {
      return null;
    }

    if (!isRole(claims.role)) {
      return null;
    }

    return {
      id: userId,
      role: claims.role,
      ...(typeof claims.email === 'string' ? { email: claims.email } : {}),
      ...(typeof claims.name === 'string' ? { name: claims.name } : {}),
    };
  }
}
