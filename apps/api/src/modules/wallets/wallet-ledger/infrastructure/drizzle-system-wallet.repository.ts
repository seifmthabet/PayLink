import { eq } from 'drizzle-orm';
import {
  ConflictDomainError,
  EntityNotFoundError,
} from '../../../../common/errors/domain.error.js';
import type { DatabaseExecutor } from '../../../../database/index.js';
import { wallets } from '../../infrastructure/wallet-ledger.schema.js';

export type SystemWalletType = 'PLATFORM_FEE' | 'BILLER_CLEARING';

/** Creates or loads an on-demand wallet inside the caller's transaction. */
export class DrizzleSystemWalletRepository {
  async ensure(
    executor: DatabaseExecutor,
    type: SystemWalletType,
    key: string,
  ): Promise<typeof wallets.$inferSelect> {
    const [created] = await executor
      .insert(wallets)
      .values({
        accountId: null,
        systemKey: key,
        walletType: type,
        currency: 'EGP',
      })
      .onConflictDoNothing()
      .returning();
    const [wallet] = created
      ? [created]
      : await executor.select().from(wallets).where(eq(wallets.systemKey, key));

    if (!wallet) {
      throw new EntityNotFoundError(
        'The system wallet could not be loaded.',
        'SYSTEM_WALLET_NOT_FOUND',
      );
    }
    if (wallet.walletType !== type || wallet.accountId !== null) {
      throw new ConflictDomainError(
        'The system wallet key is assigned to a different wallet type.',
        'SYSTEM_WALLET_TYPE_MISMATCH',
      );
    }
    return wallet;
  }
}
