import { Module } from '@nestjs/common';
import { WalletLedgerService } from './application/wallet-ledger.service.js';
import {
  WALLET_LEDGER_PORT,
  type WalletLedgerPort,
} from './application/wallet-ledger.port.js';
import { WALLET_PROVISIONING_PORT } from './application/wallet-provisioning.port.js';
import { DrizzleWalletLedgerRepository } from './infrastructure/drizzle-wallet-ledger.repository.js';

@Module({
  providers: [
    DrizzleWalletLedgerRepository,
    {
      provide: WALLET_LEDGER_PORT,
      useExisting: DrizzleWalletLedgerRepository,
    },
    {
      provide: WALLET_PROVISIONING_PORT,
      useExisting: DrizzleWalletLedgerRepository,
    },
    {
      provide: WalletLedgerService,
      useFactory: (ledger: WalletLedgerPort) => new WalletLedgerService(ledger),
      inject: [WALLET_LEDGER_PORT],
    },
  ],
  exports: [WalletLedgerService, WALLET_PROVISIONING_PORT],
})
export class WalletLedgerModule {}
