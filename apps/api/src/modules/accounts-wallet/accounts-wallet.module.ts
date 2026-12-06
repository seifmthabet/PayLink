import { Module } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import {
  ACCOUNTS_WALLET_PORT,
  PASSWORD_HASHER_PORT,
  type AccountsWalletPort,
  type PasswordHasherPort,
} from './application/accounts-wallet.port.js';
import { AccountsWalletService } from './application/accounts-wallet.service.js';
import { AccountsWalletAdminController } from './api/accounts-wallet-admin.controller.js';
import { AccountsWalletRegistrationController } from './api/accounts-wallet-registration.controller.js';
import { DrizzleAccountsWalletRepository } from './infrastructure/drizzle-accounts-wallet.repository.js';
import { WalletLedgerModule } from './wallet-ledger/wallet-ledger.module.js';

@Module({
  imports: [WalletLedgerModule],
  controllers: [
    AccountsWalletRegistrationController,
    AccountsWalletAdminController,
  ],
  providers: [
    DrizzleAccountsWalletRepository,
    {
      provide: ACCOUNTS_WALLET_PORT,
      useExisting: DrizzleAccountsWalletRepository,
    },
    {
      provide: PASSWORD_HASHER_PORT,
      useFactory: (hasher: PasswordHasher): PasswordHasherPort => ({
        hash: (password) => hasher.hash(password),
      }),
      inject: [PasswordHasher],
    },
    {
      provide: AccountsWalletService,
      useFactory: (
        repository: AccountsWalletPort,
        passwordHasher: PasswordHasherPort,
      ) => new AccountsWalletService(repository, passwordHasher),
      inject: [ACCOUNTS_WALLET_PORT, PASSWORD_HASHER_PORT],
    },
  ],
  exports: [AccountsWalletService, ACCOUNTS_WALLET_PORT, WalletLedgerModule],
})
export class AccountsWalletModule {}
