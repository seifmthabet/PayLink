import type { Role } from './roles.enum.js';

/**
 * Authenticated principal attached to the request and application context.
 */
export interface AuthenticatedUser {
  id: string;
  role: Role;
  email?: string;
  name?: string;
  verificationStatus?: 'BASIC' | 'VERIFIED';
}
