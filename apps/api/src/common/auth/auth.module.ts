import { Module } from '@nestjs/common';
import {
  ACCOUNTS_WALLET_PORT,
  AccountsWalletModule,
} from '../../modules/accounts-wallet/index.js';
import { AUTHENTICATED_USER_RESOLVER } from './auth.types.js';
import { JwtAuthProvider } from './jwt-auth.provider.js';
import { RolesPolicy } from './roles.policy.js';

/**
 * Registers the JWT authentication credential provider and foundational role policy.
 * Requires `AuthenticationModule` followed by `AuthorizationModule` in `AppModule`.
 */
@Module({
  imports: [AccountsWalletModule],
  providers: [
    JwtAuthProvider,
    RolesPolicy,
    {
      provide: AUTHENTICATED_USER_RESOLVER,
      useExisting: ACCOUNTS_WALLET_PORT,
    },
  ],
  exports: [JwtAuthProvider, RolesPolicy],
})
export class AuthModule {}
