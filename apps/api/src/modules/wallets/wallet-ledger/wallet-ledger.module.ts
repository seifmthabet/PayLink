import { Module } from '@nestjs/common';
import { WalletLedgerService } from './application/wallet-ledger.service.js';
import {
  PAYMENT_LEDGER_READ_PORT,
  WALLET_LEDGER_PORT,
  type WalletLedgerPort,
} from './application/wallet-ledger.port.js';
import { WALLET_PROVISIONING_PORT } from './application/wallet-provisioning.port.js';
import { DrizzleWalletLedgerRepository } from './infrastructure/drizzle-wallet-ledger.repository.js';
import { WalletHoldService } from './application/wallet-hold.service.js';
import { WALLET_HOLD_PORT, type WalletHoldPort } from './application/wallet-hold.port.js';
import { WALLET_LIMIT_USAGE_PORT } from './application/wallet-limit-usage.port.js';
import { AuditModule } from '../../audit/index.js';
import { WalletController } from '../api/wallet.controller.js';

@Module({
  imports: [AuditModule],
  controllers: [WalletController],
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
    { provide: WALLET_HOLD_PORT, useExisting: DrizzleWalletLedgerRepository },
    {
      provide: WALLET_LIMIT_USAGE_PORT,
      useExisting: DrizzleWalletLedgerRepository,
    },
    {
      provide: PAYMENT_LEDGER_READ_PORT,
      useExisting: DrizzleWalletLedgerRepository,
    },
    {
      provide: WalletLedgerService,
      useFactory: (ledger: WalletLedgerPort) => new WalletLedgerService(ledger),
      inject: [WALLET_LEDGER_PORT],
    },
    {
      provide: WalletHoldService,
      useFactory: (holds: WalletHoldPort) => new WalletHoldService(holds),
      inject: [WALLET_HOLD_PORT],
    },
  ],
  exports: [
    WalletLedgerService,
    WalletHoldService,
    WALLET_PROVISIONING_PORT,
    WALLET_HOLD_PORT,
    WALLET_LIMIT_USAGE_PORT,
    PAYMENT_LEDGER_READ_PORT,
  ],
})
export class WalletLedgerModule {}
