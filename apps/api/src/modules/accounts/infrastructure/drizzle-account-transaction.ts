import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRANSACTION_FACTORY } from '../../audit/index.js';
import type { AuditTransactionFactory } from '../../audit/index.js';
import {
  DATABASE_CONNECTION,
  type Database,
} from '../../../database/index.js';
import {
  WALLET_PROVISIONING_PORT,
  type WalletProvisioningPort,
} from '../../wallets/index.js';
import type {
  AccountTransactionContext,
  AccountTransactionPort,
} from '../application/account-transaction.port.js';
import { DrizzleAccountRepository } from './drizzle-account.repository.js';

/**
 * Opens one PostgreSQL transaction and binds the account repository, wallet
 * provisioning and the audit trail to it. The wallets module never imports
 * accounts; it only receives the opaque transaction handle.
 */
@Injectable()
export class DrizzleAccountTransaction implements AccountTransactionPort {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    @Inject(WALLET_PROVISIONING_PORT)
    private readonly walletProvisioning: WalletProvisioningPort,
    @Inject(AUDIT_TRANSACTION_FACTORY)
    private readonly auditTransactionFactory: AuditTransactionFactory,
  ) {}

  run<T>(
    work: (context: AccountTransactionContext) => Promise<T>,
  ): Promise<T> {
    return this.db.transaction((transaction) =>
      work({
        accounts: new DrizzleAccountRepository(transaction),
        walletProvisioning: {
          createWalletForAccount: (accountId, _tx, auditContext) =>
            this.walletProvisioning.createWalletForAccount(
              accountId,
              transaction,
              auditContext,
            ),
        },
        audit: this.auditTransactionFactory.forTransaction(transaction),
      }),
    );
  }
}
