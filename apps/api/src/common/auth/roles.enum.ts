/**
 * Platform roles defined for PayLink access control.
 */
export enum Role {
  Customer = 'customer',
  Agent = 'agent',
  Support = 'support',
  Admin = 'admin',
}

export const ALL_ROLES: readonly Role[] = Object.values(Role);

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ALL_ROLES as readonly string[]).includes(value);
}
