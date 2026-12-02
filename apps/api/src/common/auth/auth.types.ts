import type { JwtClaims } from '@nestjs/authentication';
import type { AuthenticatedUser } from './authenticated-user.js';

export type { AuthenticatedUser };

/**
 * Optional extension hook for resolving the current user from verified JWT claims
 * (for example, loading live account status and role from the database).
 */
export const AUTHENTICATED_USER_RESOLVER = Symbol(
  'AUTHENTICATED_USER_RESOLVER',
);

export interface AuthenticatedUserResolver {
  resolve(
    claims: JwtClaims,
  ): Promise<AuthenticatedUser | null> | AuthenticatedUser | null;
}

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: AuthenticatedUser;
    refreshTokens: false;
  }
}
