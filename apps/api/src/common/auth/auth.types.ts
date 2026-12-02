import type { JwtClaims } from '@nestjs/authentication';
import type { Role } from './roles.enum.js';

/**
 * Authenticated principal attached to the request and AuthenticationContext.
 */
export interface AuthenticatedUser {
  id: string;
  role: Role;
  email?: string;
  name?: string;
}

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
