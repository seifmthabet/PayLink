import { Policy } from '@nestjs/authorization';
import type { AuthenticatedUser } from './auth.types.js';
import type { Role } from './roles.enum.js';

/**
 * Foundational role-based authorization policy for PayLink.
 * Domain-specific resource and action permissions belong in dedicated feature policies.
 */
@Policy()
export class RolesPolicy {
  hasRole(
    user: AuthenticatedUser | null,
    allowedRoles: readonly Role[],
  ): boolean {
    if (!user) {
      return false;
    }

    return allowedRoles.includes(user.role);
  }
}
