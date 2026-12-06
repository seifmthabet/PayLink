import { Module } from '@nestjs/common';
import { WalletLedgerModule } from './wallet-ledger/wallet-ledger.module.js';

@Module({
  imports: [WalletLedgerModule],
  exports: [WalletLedgerModule],
})
export class AccountsWalletModule {}
