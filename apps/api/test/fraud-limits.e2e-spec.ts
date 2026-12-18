import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { type Clock } from '@repo/shared-kernel';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import { DrizzleAccountVerificationAdapter } from '../src/modules/accounts/infrastructure/drizzle-account-verification.adapter.js';
import { ReserveAccountLimitUseCase } from '../src/modules/fraud/application/reserve-account-limit.use-case.js';
import { DrizzleAccountLimitRepository } from '../src/modules/fraud/infrastructure/drizzle-account-limit.repository.js';
import { DrizzlePaymentLimitUsageAdapter } from '../src/modules/payments/infrastructure/drizzle-payment-limit-usage.adapter.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import { DrizzleWalletLedgerRepository } from '../src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');
const clock: Clock = { now: vi.fn(() => NOW) };

describe('fraud daily limits (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let useCase: ReserveAccountLimitUseCase;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    const auditFactory = new DrizzleAuditTransactionFactory();
    const paymentUsage = new DrizzlePaymentLimitUsageAdapter(testDb.db);
    const walletRepository = new DrizzleWalletLedgerRepository(
      testDb.db,
      auditFactory,
    );
    const accountLimitRepository = new DrizzleAccountLimitRepository(
      testDb.db,
      auditFactory,
      paymentUsage,
      walletRepository,
    );
    const accounts = new DrizzleAccountVerificationAdapter(testDb.db);
    const settings = {
      getFraudSettings: vi.fn().mockResolvedValue({
        basicDailyLimit: '3000.00',
        verifiedDailyLimit: '30000.00',
        minimumPaymentAmount: '5.00',
        maximumPaymentAmount: '10000.00',
      }),
    };
    const limits = {
      getLimits: vi.fn().mockReturnValue({
        singlePaymentLimit: '100000.00',
        dailyLimit: '3000.00',
      }),
    };
    useCase = new ReserveAccountLimitUseCase(
      accounts,
      settings,
      limits,
      accountLimitRepository,
      clock,
    );
    ledger = new WalletLedgerService(walletRepository);
    holds = new WalletHoldService(walletRepository);
  });

  afterAll(async () => testDb?.stop());

  async function createAccount(): Promise<string> {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Fraud Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );
    return accountId;
  }

  async function createWallet(accountId: string): Promise<string> {
    const wallet = await ledger.createWalletForAccount(accountId);
    await ledger.topUpWithCard({
      accountId,
      amount: '10000.00',
      actorId: accountId,
      idempotencyKey: `topup-${accountId}`,
    });
    return wallet.id;
  }

  async function insertCompletedPayment(
    accountId: string,
    paymentId: string,
    total: string,
  ): Promise<void> {
    await testDb.pool.query(
      `INSERT INTO payments.payment
         (id, reference, customer_id, biller_id, paying_account_id, amount, fee, commission,
          total, status, created_at, updated_at)
       VALUES ($1, $2, $3, 'biller-e2e', $3, $4, 0, 0, $4, 'COMPLETED', $5, $5)`,
      [paymentId, `PAY-${paymentId}`, accountId, total, NOW],
    );
  }

  it('serializes concurrent requests so only one can fit', async () => {
    const accountId = await createAccount();
    const paymentId = randomUUID();
    await insertCompletedPayment(accountId, paymentId, '2000.00');

    const results = await Promise.allSettled([
      useCase.reserve({
        accountId,
        paymentId: randomUUID(),
        amount: '1500.00',
      }),
      useCase.reserve({
        accountId,
        paymentId: randomUUID(),
        amount: '1000.00',
      }),
    ]);

    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({
      reason: { code: 'ACCOUNT_LIMIT_EXCEEDED' },
    });
  });

  it('counts an active wallet hold in daily usage', async () => {
    const accountId = await createAccount();
    const walletId = await createWallet(accountId);
    const hold = await holds.holdFunds({
      paymentId: randomUUID(),
      walletId,
      amount: '2000.00',
      actorId: accountId,
      actorType: 'USER',
      correlationId: 'active-hold',
    });
    // Align the hold timestamp with the fixed test clock.
    await testDb.pool.query(
      `UPDATE wallet.holds SET created_at = $1 WHERE id = $2`,
      [NOW, hold.id],
    );

    await expect(
      useCase.reserve({
        accountId,
        paymentId: randomUUID(),
        amount: '1001.00',
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LIMIT_EXCEEDED' });
  });

  it('does not count a captured hold twice', async () => {
    const accountId = await createAccount();
    const walletId = await createWallet(accountId);
    const paymentId = randomUUID();
    await holds.holdFunds({
      paymentId,
      walletId,
      amount: '2000.00',
      actorId: accountId,
      actorType: 'USER',
      correlationId: paymentId,
    });
    await insertCompletedPayment(accountId, paymentId, '2000.00');
    await holds.captureHold({
      paymentId,
      billAmount: '1950.00',
      fee: '50.00',
      commission: '0.00',
      billerId: 'biller-e2e',
      actorId: accountId,
    });

    await expect(
      useCase.reserve({
        accountId,
        paymentId: randomUUID(),
        amount: '1000.00',
      }),
    ).resolves.toBeDefined();
  });
});
