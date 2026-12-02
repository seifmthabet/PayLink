import { Can } from '@nestjs/authorization';
import type { Role } from './roles.enum.js';
import { RolesPolicy } from './roles.policy.js';

/**
 * Restricts a controller or route handler to callers holding at least one of the specified roles.
 * Integrates with `@nestjs/authorization` so routes without `@Roles()`, `@Can()`, `@Can.Anyone()`,
 * or `@Public()` remain denied by default.
 */
export function Roles(...roles: Role[]): ClassDecorator & MethodDecorator {
  if (roles.length === 0) {
    throw new Error('@Roles() requires at least one role.');
  }

  return Can(RolesPolicy, 'hasRole', () => [roles]);
}
