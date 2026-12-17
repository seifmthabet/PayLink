import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AuditTransactionFactory } from '../src/modules/audit/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import type { DatabaseExecutor } from '../src/database/index.js';
import { WalletHoldService } from '../src/modules/wallets/index.js';
import { WalletLedgerService } from '../src/modules/wallets/wallet-ledger/application/wallet-ledger.service.js';
import { DrizzleWalletLedgerRepository } from '../src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.js';
import {
  ledgerEntries,
  ledgerTransactions,
} from '../src/modules/wallets/infrastructure/wallet-ledger.schema.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

function postgresErrorCode(error: unknown): string | undefined {
  let current: unknown = error;

  while (current && typeof current === 'object') {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') {
      return code;
    }
    current = (current as { cause?: unknown }).cause;
  }

  return undefined;
}

async function expectPostgresError(
  operation: Promise<unknown>,
  expectedCode: string,
): Promise<void> {
  let error: unknown;
  try {
    await operation;
  } catch (caught) {
    error = caught;
  }
  expect(postgresErrorCode(error)).toBe(expectedCode);
}

/**
 * Holds, buckets and the wallet row lock against a real PostgreSQL with the
 * real migrations. The database is never mocked: only the audit adapter is
 * wrapped so one test can prove a failed audit rolls the hold back.
 */
describe('wallet holds (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;
  let auditFails = false;

  const auditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown) {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(event) {
          if (auditFails) {
            throw new Error('audit store unavailable');
          }
          await real.record(event);
        },
      };
    },
  };

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    const repository = new DrizzleWalletLedgerRepository(
      testDb.db,
      auditFactory,
    );
    ledger = new WalletLedgerService(repository);
    holds = new WalletHoldService(repository);
  });

  afterAll(async () => {
    await testDb?.stop();
  });

  async function createWallet(): Promise<string> {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email) VALUES ($1, 'customer', 'Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );
    const wallet = await ledger.createWalletForAccount(accountId);
    return wallet.id;
  }

  async function createFundedWallet(amount = '1000.00'): Promise<string> {
    const walletId = await createWallet();
    const fundingWalletId = await createWallet();

    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount },
        { walletId: fundingWalletId, amount: `-${amount}` },
      ],
    });

    return walletId;
  }

  it('moves the amount from available to held with exact balances', async () => {
    const walletId = await createFundedWallet('1000.00');
    const paymentId = randomUUID();

    const hold = await holds.holdFunds({
      paymentId,
      walletId,
      amount: '250.00',
      actorId: 'customer-1',
    });

    expect(hold).toMatchObject({
      paymentId,
      walletId,
      amount: '250.00',
      status: 'ACTIVE',
      capturedAt: null,
      releasedAt: null,
    });

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '750.00',
      held: '250.00',
      total: '1000.00',
    });

    const audit = await testDb.pool.query<{
      actor_id: string;
      details: { paymentId: string; walletId: string; amount: string };
    }>(
      `SELECT actor_id, details FROM audit.audit_log WHERE action = 'wallet.hold.succeeded' AND entity_id = $1`,
      [hold.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({
      actor_id: 'customer-1',
      details: { paymentId, walletId, amount: '250.00' },
    });
  });

  it('keeps getWalletBalance returning available funds once a hold exists', async () => {
    const walletId = await createFundedWallet('400.00');

    await holds.holdFunds({
      paymentId: randomUUID(),
      walletId,
      amount: '150.00',
      actorId: 'customer-1',
    });

    await expect(ledger.getWalletBalance(walletId)).resolves.toBe('250.00');
  });

  it('rejects insufficient funds without writing a hold or a ledger row', async () => {
    const walletId = await createFundedWallet('100.00');
    const paymentId = randomUUID();

    await expect(
      holds.holdFunds({
        paymentId,
        walletId,
        amount: '150.00',
        actorId: 'customer-1',
      }),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_FUNDS' });

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '100.00',
      held: '0.00',
      total: '100.00',
    });

    const persistedHolds = await testDb.pool.query(
      'SELECT id FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(persistedHolds.rows).toHaveLength(0);

    const persistedEntries = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_entries WHERE payment_id = $1',
      [paymentId],
    );
    expect(persistedEntries.rows).toHaveLength(0);
  });

  it('replays the same payment and amount without writing again', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    const first = await holds.holdFunds({
      paymentId,
      walletId,
      amount: '300.00',
      actorId: 'customer-1',
    });
    const replay = await holds.holdFunds({
      paymentId,
      walletId,
      amount: '300.00',
      actorId: 'customer-1',
    });

    expect(replay.id).toBe(first.id);
    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '200.00',
      held: '300.00',
      total: '500.00',
    });

    const holdRows = await testDb.pool.query(
      'SELECT id FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(holdRows.rows).toHaveLength(1);

    const transactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(transactions.rows).toHaveLength(1);

    const auditRows = await testDb.pool.query(
      `SELECT id FROM audit.audit_log WHERE action = 'wallet.hold.succeeded' AND entity_id = $1`,
      [first.id],
    );
    expect(auditRows.rows).toHaveLength(1);
  });

  it('conflicts when the same payment is replayed with a different amount', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    await holds.holdFunds({
      paymentId,
      walletId,
      amount: '100.00',
      actorId: 'customer-1',
    });

    await expect(
      holds.holdFunds({
        paymentId,
        walletId,
        amount: '200.00',
        actorId: 'customer-1',
      }),
    ).rejects.toMatchObject({ code: 'HOLD_AMOUNT_MISMATCH' });

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '400.00',
      held: '100.00',
      total: '500.00',
    });
  });

  it('never lets two concurrent holds overdraw the same wallet', async () => {
    const walletId = await createFundedWallet('1000.00');

    const results = await Promise.allSettled([
      holds.holdFunds({
        paymentId: randomUUID(),
        walletId,
        amount: '800.00',
        actorId: 'customer-1',
      }),
      holds.holdFunds({
        paymentId: randomUUID(),
        walletId,
        amount: '800.00',
        actorId: 'customer-1',
      }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(
      1,
    );
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected).toMatchObject({
      status: 'rejected',
      reason: { code: 'INSUFFICIENT_FUNDS' },
    });

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '200.00',
      held: '800.00',
      total: '1000.00',
    });
  });

  it('serializes two concurrent holds for the same payment into one hold', async () => {
    const walletId = await createFundedWallet('1000.00');
    const paymentId = randomUUID();

    const [first, second] = await Promise.all([
      holds.holdFunds({
        paymentId,
        walletId,
        amount: '400.00',
        actorId: 'customer-1',
      }),
      holds.holdFunds({
        paymentId,
        walletId,
        amount: '400.00',
        actorId: 'customer-1',
      }),
    ]);

    expect(first.id).toBe(second.id);

    const holdRows = await testDb.pool.query(
      'SELECT id FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(holdRows.rows).toHaveLength(1);

    const transactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(transactions.rows).toHaveLength(1);
  });

  it('locks multi-wallet transactions in ascending order without deadlocking', async () => {
    const firstWalletId = await createWallet();
    const secondWalletId = await createWallet();
    const [low, high] = [firstWalletId, secondWalletId].sort();

    await expect(
      Promise.all([
        ledger.createLedgerTransaction({
          reference: randomUUID(),
          entries: [
            { walletId: low!, amount: '10.00' },
            { walletId: high!, amount: '-10.00' },
          ],
        }),
        ledger.createLedgerTransaction({
          reference: randomUUID(),
          entries: [
            { walletId: high!, amount: '5.00' },
            { walletId: low!, amount: '-5.00' },
          ],
        }),
      ]),
    ).resolves.toHaveLength(2);

    await expect(holds.getWalletBalances(low!)).resolves.toEqual({
      available: '5.00',
      held: '0.00',
      total: '5.00',
    });
    await expect(holds.getWalletBalances(high!)).resolves.toEqual({
      available: '-5.00',
      held: '0.00',
      total: '-5.00',
    });
  });

  it('rolls the hold, ledger rows and audit back when the audit write fails', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    auditFails = true;
    try {
      await expect(
        holds.holdFunds({
          paymentId,
          walletId,
          amount: '200.00',
          actorId: 'customer-1',
        }),
      ).rejects.toThrow('audit store unavailable');
    } finally {
      auditFails = false;
    }

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '500.00',
      held: '0.00',
      total: '500.00',
    });

    const persistedHolds = await testDb.pool.query(
      'SELECT id FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(persistedHolds.rows).toHaveLength(0);

    const persistedTransactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(persistedTransactions.rows).toHaveLength(0);
  });

  it('commits the hold before the use case returns', async () => {
    const walletId = await createFundedWallet('300.00');
    const paymentId = randomUUID();

    const hold = await holds.holdFunds({
      paymentId,
      walletId,
      amount: '120.00',
      actorId: 'customer-1',
    });

    const visible = await testDb.pool.query<{ id: string; status: string }>(
      'SELECT id, status FROM wallet.holds WHERE id = $1',
      [hold.id],
    );
    expect(visible.rows[0]).toMatchObject({ id: hold.id, status: 'ACTIVE' });
  });

  it('refuses to hold funds for a wallet that does not exist', async () => {
    await expect(
      holds.holdFunds({
        paymentId: randomUUID(),
        walletId: randomUUID(),
        amount: '10.00',
        actorId: 'customer-1',
      }),
    ).rejects.toMatchObject({ code: 'WALLET_NOT_FOUND' });
  });

  it('commits a hold inside a caller transaction with its ledger rows and audit', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    const hold = await testDb.db.transaction((tx) =>
      holds.holdFunds(
        {
          paymentId,
          walletId,
          amount: '200.00',
          actorId: 'customer-1',
        },
        { transaction: tx },
      ),
    );

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '300.00',
      held: '200.00',
      total: '500.00',
    });

    const persisted = await testDb.pool.query<{ id: string; status: string }>(
      'SELECT id, status FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(persisted.rows).toEqual([{ id: hold.id, status: 'ACTIVE' }]);

    const transactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(transactions.rows).toHaveLength(1);

    const audit = await testDb.pool.query(
      `SELECT id FROM audit.audit_log WHERE action = 'wallet.hold.succeeded' AND entity_id = $1`,
      [hold.id],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('rolls back the hold, ledger rows and audit with a caller transaction', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    await expect(
      testDb.db.transaction(async (tx) => {
        await holds.holdFunds(
          {
            paymentId,
            walletId,
            amount: '200.00',
            actorId: 'customer-1',
          },
          { transaction: tx },
        );
        throw new Error('caller rollback');
      }),
    ).rejects.toThrow('caller rollback');

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '500.00',
      held: '0.00',
      total: '500.00',
    });

    const persisted = await testDb.pool.query(
      'SELECT id FROM wallet.holds WHERE payment_id = $1',
      [paymentId],
    );
    expect(persisted.rows).toHaveLength(0);

    const transactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(transactions.rows).toHaveLength(0);

    const audit = await testDb.pool.query(
      `SELECT id FROM audit.audit_log WHERE action = 'wallet.hold.succeeded' AND details->>'paymentId' = $1`,
      [paymentId],
    );
    expect(audit.rows).toHaveLength(0);
  });

  it('replays a hold inside a caller transaction without writing again', async () => {
    const walletId = await createFundedWallet('500.00');
    const paymentId = randomUUID();

    const hold = await testDb.db.transaction(async (tx) => {
      const first = await holds.holdFunds(
        {
          paymentId,
          walletId,
          amount: '200.00',
          actorId: 'customer-1',
        },
        { transaction: tx },
      );
      const replay = await holds.holdFunds(
        {
          paymentId,
          walletId,
          amount: '200.00',
          actorId: 'customer-1',
        },
        { transaction: tx },
      );
      expect(replay.id).toBe(first.id);
      return first;
    });

    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({
      available: '300.00',
      held: '200.00',
      total: '500.00',
    });

    const transactions = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [`hold:${paymentId}`],
    );
    expect(transactions.rows).toHaveLength(1);

    const audit = await testDb.pool.query(
      `SELECT id FROM audit.audit_log WHERE action = 'wallet.hold.succeeded' AND entity_id = $1`,
      [hold.id],
    );
    expect(audit.rows).toHaveLength(1);
  });

  it('keeps the deferred zero-sum trigger as defence in depth for hold entries', async () => {
    const walletId = await createFundedWallet('100.00');

    await expectPostgresError(
      testDb.db.transaction(async (tx) => {
        const [transaction] = await tx
          .insert(ledgerTransactions)
          .values({ reference: randomUUID() })
          .returning();

        if (!transaction) throw new Error('Ledger transaction was not created.');

        await tx.insert(ledgerEntries).values({
          ledgerTransactionId: transaction.id,
          walletId,
          amount: '-100.00',
          bucket: 'HELD',
          entryType: 'HOLD',
        });
      }),
      '23514',
    );
  });
});
