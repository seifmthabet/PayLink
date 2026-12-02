import { Module } from '@nestjs/common';
import { JwtAuthProvider } from './jwt-auth.provider.js';
import { RolesPolicy } from './roles.policy.js';

/**
 * Registers the JWT authentication credential provider and foundational role policy.
 * Requires `AuthenticationModule` followed by `AuthorizationModule` in `AppModule`.
 */
@Module({
  providers: [JwtAuthProvider, RolesPolicy],
  exports: [JwtAuthProvider, RolesPolicy],
})
export class AuthModule {}
