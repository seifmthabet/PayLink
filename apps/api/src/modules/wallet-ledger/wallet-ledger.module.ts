import { Module } from '@nestjs/common';
import { WalletLedgerService } from './application/wallet-ledger.service.js';
import {
  WALLET_LEDGER_PORT,
  type WalletLedgerPort,
} from './application/wallet-ledger.port.js';
import { DrizzleWalletLedgerRepository } from './infrastructure/drizzle-wallet-ledger.repository.js';

@Module({
  providers: [
    DrizzleWalletLedgerRepository,
    {
      provide: WALLET_LEDGER_PORT,
      useExisting: DrizzleWalletLedgerRepository,
    },
    {
      provide: WalletLedgerService,
      useFactory: (ledger: WalletLedgerPort) => new WalletLedgerService(ledger),
      inject: [WALLET_LEDGER_PORT],
    },
  ],
  exports: [WalletLedgerService],
})
export class WalletLedgerModule {}
