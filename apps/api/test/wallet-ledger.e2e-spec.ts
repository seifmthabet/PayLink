import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { DatabaseExecutor } from '../src/database/index.js';
import type { AuditTransactionFactory } from '../src/modules/audit/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import { DrizzleWalletLedgerRepository } from '../src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.js';
import {
  ledgerEntries,
  ledgerTransactions,
} from '../src/modules/wallets/infrastructure/wallet-ledger.schema.js';
import { WalletLedgerService } from '../src/modules/wallets/wallet-ledger/application/wallet-ledger.service.js';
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

describe('wallet ledger (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let ledger: WalletLedgerService;
  let auditFails = false;

  const passingAuditFactory = new DrizzleAuditTransactionFactory();
  const controllableAuditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown) {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(event, options) {
          if (auditFails) {
            throw new Error('audit store unavailable');
          }
          await real.record(event, options);
        },
      };
    },
  };

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    ledger = new WalletLedgerService(
      new DrizzleWalletLedgerRepository(testDb.db, controllableAuditFactory),
    );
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

  it('refuses to create a wallet for an account that does not exist', async () => {
    const repository = new DrizzleWalletLedgerRepository(
      testDb.db,
      passingAuditFactory,
    );

    await expect(
      repository.createWalletForAccount(randomUUID()),
    ).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
  });

  it('audits wallet creation and ledger transactions in the same transaction and rolls back on audit failure', async () => {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email) VALUES ($1, 'customer', 'Audit Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );

    auditFails = true;
    try {
      await expect(ledger.createWalletForAccount(accountId)).rejects.toThrow(
        'audit store unavailable',
      );
    } finally {
      auditFails = false;
    }

    const rolledBackWallets = await testDb.pool.query(
      'SELECT id FROM wallet.wallets WHERE account_id = $1',
      [accountId],
    );
    expect(rolledBackWallets.rows).toHaveLength(0);

    const wallet = await ledger.createWalletForAccount(accountId, {
      actorId: accountId,
      actorType: 'USER',
      correlationId: accountId,
    });
    const counterpartyId = await createWallet();

    const walletAudit = await testDb.pool.query(
      `SELECT action, actor_id, actor_type, correlation_id FROM audit.audit_log WHERE entity_type = 'wallet' AND entity_id = $1`,
      [wallet.id],
    );
    expect(walletAudit.rows).toEqual([
      {
        action: 'wallet.created',
        actor_id: accountId,
        actor_type: 'USER',
        correlation_id: accountId,
      },
    ]);

    const failingRef = randomUUID();
    auditFails = true;
    try {
      await expect(
        ledger.createLedgerTransaction({
          reference: failingRef,
          entries: [
            { walletId: wallet.id, amount: '10.00' },
            { walletId: counterpartyId, amount: '-10.00' },
          ],
        }),
      ).rejects.toThrow('audit store unavailable');
    } finally {
      auditFails = false;
    }

    const rolledBackTx = await testDb.pool.query(
      'SELECT id FROM wallet.ledger_transactions WHERE reference = $1',
      [failingRef],
    );
    expect(rolledBackTx.rows).toHaveLength(0);
  });

  it('creates a zero-sum transaction whose entries may be inserted separately', async () => {
    const debitWallet = await createWallet();
    const creditWallet = await createWallet();
    const reference = randomUUID();

    await testDb.db.transaction(async (tx) => {
      const [transaction] = await tx
        .insert(ledgerTransactions)
        .values({ reference })
        .returning();

      if (!transaction) throw new Error('Ledger transaction was not created.');

      await tx.insert(ledgerEntries).values({
        ledgerTransactionId: transaction.id,
        walletId: creditWallet,
        amount: '25.00',
      });
      await tx.insert(ledgerEntries).values({
        ledgerTransactionId: transaction.id,
        walletId: debitWallet,
        amount: '-25.00',
      });
    });

    const [transaction] = await testDb.db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, reference));
    const entries = await testDb.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.ledgerTransactionId, transaction!.id));

    expect(entries).toHaveLength(2);
  });

  it('rejects a non-zero sum before persisting', async () => {
    const walletId = await createWallet();
    const reference = randomUUID();

    expect(() =>
      ledger.createLedgerTransaction({
        reference,
        entries: [{ walletId, amount: '1.00' }],
      }),
    ).toThrow(
      expect.objectContaining({ code: 'LEDGER_TRANSACTION_NOT_BALANCED' }),
    );

    const [persisted] = await testDb.db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, reference));
    expect(persisted).toBeUndefined();
  });

  it('rejects ledger entry updates and deletes', async () => {
    const walletId = await createWallet();
    const otherWalletId = await createWallet();
    const created = await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '1.00' },
        { walletId: otherWalletId, amount: '-1.00' },
      ],
    });
    const entryId = created.entries[0]!.id;

    await expectPostgresError(
      testDb.db
        .update(ledgerEntries)
        .set({ amount: '2.00' })
        .where(eq(ledgerEntries.id, entryId)),
      '55000',
    );
    await expectPostgresError(
      testDb.db.delete(ledgerEntries).where(eq(ledgerEntries.id, entryId)),
      '55000',
    );
  });

  it('rejects ledger transaction updates and deletes', async () => {
    const walletId = await createWallet();
    const otherWalletId = await createWallet();
    const created = await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '1.00' },
        { walletId: otherWalletId, amount: '-1.00' },
      ],
    });

    await expectPostgresError(
      testDb.db
        .update(ledgerTransactions)
        .set({ description: 'changed' })
        .where(eq(ledgerTransactions.id, created.id)),
      '55000',
    );
    await expectPostgresError(
      testDb.db
        .delete(ledgerTransactions)
        .where(eq(ledgerTransactions.id, created.id)),
      '55000',
    );
  });

  it('calculates balances from entries and returns zero for an empty wallet', async () => {
    const walletId = await createWallet();
    const counterpartyId = await createWallet();
    const emptyWalletId = await createWallet();

    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '5.25' },
        { walletId: counterpartyId, amount: '-5.25' },
      ],
    });
    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '2.75' },
        { walletId: counterpartyId, amount: '-2.75' },
      ],
    });

    await expect(ledger.getWalletBalance(walletId)).resolves.toBe('8.00');
    await expect(ledger.getWalletBalance(emptyWalletId)).resolves.toBe('0.00');
  });

  it('keeps the deferred zero-sum trigger as defence in depth', async () => {
    const walletId = await createWallet();
    const reference = randomUUID();
    const repository = new DrizzleWalletLedgerRepository(
      testDb.db,
      passingAuditFactory,
    );

    await expect(
      repository.createLedgerTransaction({
        reference,
        entries: [{ walletId, amount: '1.00' }],
      }),
    ).rejects.toMatchObject({
      code: 'LEDGER_TRANSACTION_NOT_BALANCED',
    });

    const [transaction] = await testDb.db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, reference));
    const entries = await testDb.db
      .select()
      .from(ledgerEntries)
      .where(eq(ledgerEntries.walletId, walletId));

    expect(transaction).toBeUndefined();
    expect(entries).toHaveLength(0);
  });

  it('keeps decimal amounts exact without binary floating-point arithmetic', async () => {
    const walletId = await createWallet();
    const counterpartyId = await createWallet();

    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '0.10' },
        { walletId: counterpartyId, amount: '-0.10' },
      ],
    });
    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '0.20' },
        { walletId: counterpartyId, amount: '-0.20' },
      ],
    });

    await expect(ledger.getWalletBalance(walletId)).resolves.toBe('0.30');
  });

  it('does not validate the deferred zero-sum constraint before commit', async () => {
    const walletId = await createWallet();
    const counterpartyId = await createWallet();
    let callbackCompleted = false;

    await testDb.db.transaction(async (tx) => {
      const [transaction] = await tx
        .insert(ledgerTransactions)
        .values({ reference: randomUUID() })
        .returning();

      if (!transaction) throw new Error('Ledger transaction was not created.');

      await tx.insert(ledgerEntries).values({
        ledgerTransactionId: transaction.id,
        walletId,
        amount: '3.00',
      });
      await tx.insert(ledgerEntries).values({
        ledgerTransactionId: transaction.id,
        walletId: counterpartyId,
        amount: '-3.00',
      });
      callbackCompleted = true;
    });

    expect(callbackCompleted).toBe(true);
  });

  it('rejects a transaction with no entries at commit time', async () => {
    const reference = randomUUID();
    let callbackCompleted = false;

    await expectPostgresError(
      testDb.db.transaction(async (tx) => {
        await tx.insert(ledgerTransactions).values({ reference });
        callbackCompleted = true;
      }),
      '23514',
    );

    expect(callbackCompleted).toBe(true);
    const rows = await testDb.db
      .select()
      .from(ledgerTransactions)
      .where(eq(ledgerTransactions.reference, reference));
    expect(rows).toHaveLength(0);
  });

  it('rejects a self-transfer on the same wallet and leaves the balance unchanged', async () => {
    const walletId = await createWallet();
    const fundingWalletId = await createWallet();

    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId, amount: '1000.00' },
        { walletId: fundingWalletId, amount: '-1000.00' },
      ],
    });

    expect(() =>
      ledger.createLedgerTransaction({
        reference: randomUUID(),
        description: 'Self transfer',
        entries: [
          { walletId, amount: '-1000.00', bucket: 'AVAILABLE' },
          { walletId, amount: '1000.00', bucket: 'AVAILABLE' },
        ],
      }),
    ).toThrow(
      expect.objectContaining({ code: 'LEDGER_SELF_TRANSFER_NOT_ALLOWED' }),
    );

    await expect(ledger.getWalletBalance(walletId)).resolves.toBe('1000.00');
  });

  it('credits the wallet on a simulated card top-up with idempotent replay and audit trail', async () => {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email) VALUES ($1, 'customer', 'Card Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );
    const wallet = await ledger.createWalletForAccount(accountId);

    const first = await ledger.topUpWithCard({
      accountId,
      amount: '250.00',
      actorId: accountId,
      idempotencyKey: 'sim-card-1',
      cardToken: 'tok_sim_visa',
    });

    expect(first).toMatchObject({
      amount: '250.00',
      method: 'card',
      currency: 'EGP',
      status: 'completed',
    });
    await expect(ledger.getWalletBalance(wallet.id)).resolves.toBe('250.00');

    const replay = await ledger.topUpWithCard({
      accountId,
      amount: '250.00',
      actorId: accountId,
      idempotencyKey: 'sim-card-1',
    });
    expect(replay.id).toBe(first.id);
    await expect(ledger.getWalletBalance(wallet.id)).resolves.toBe('250.00');

    await expect(
      ledger.topUpWithCard({
        accountId,
        amount: '300.00',
        actorId: accountId,
        idempotencyKey: 'sim-card-1',
      }),
    ).rejects.toMatchObject({ code: 'TOPUP_IDEMPOTENCY_KEY_REUSED' });

    const auditRows = await testDb.pool.query(
      `SELECT action, details FROM audit.audit_log WHERE entity_id = $1 AND action = 'wallet.topup.succeeded'`,
      [first.id],
    );
    expect(auditRows.rows).toHaveLength(1);
    expect(auditRows.rows[0]?.details).toMatchObject({
      method: 'card',
      simulated: true,
      amount: '250.00',
    });
  });
});
