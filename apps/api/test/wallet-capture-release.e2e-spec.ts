import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AuditTransactionFactory } from '../src/modules/audit/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import type { DatabaseExecutor } from '../src/database/index.js';
import { WalletHoldService, WalletLedgerService } from '../src/modules/wallets/index.js';
import { DrizzleWalletLedgerRepository } from '../src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

describe('wallet capture and release (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;
  let auditFails = false;

  const auditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown) {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(event) {
          if (auditFails) throw new Error('audit store unavailable');
          await real.record(event);
        },
      };
    },
  };

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });
    const repository = new DrizzleWalletLedgerRepository(testDb.db, auditFactory);
    ledger = new WalletLedgerService(repository);
    holds = new WalletHoldService(repository);
  });

  afterAll(async () => testDb?.stop());

  async function createWallet(type: 'CUSTOMER' | 'AGENT' = 'CUSTOMER') {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email) VALUES ($1, $2, 'Test User', $3)`,
      [accountId, type === 'AGENT' ? 'agent' : 'customer', `${accountId}@example.test`],
    );
    const wallet = await ledger.createWalletForAccount(accountId);
    if (type === 'AGENT') {
      await testDb.pool.query(`UPDATE wallet.wallets SET wallet_type = 'AGENT' WHERE id = $1`, [wallet.id]);
    }
    return wallet.id;
  }

  async function createFundedWallet(amount = '1000.00') {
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

  async function createHold(amount = '100.00') {
    const walletId = await createFundedWallet(amount);
    const paymentId = randomUUID();
    const hold = await holds.holdFunds({ paymentId, walletId, amount, actorId: 'customer-1' });
    return { walletId, paymentId, hold };
  }

  async function rows(query: string, values: unknown[] = []) {
    return (await testDb.pool.query(query, values)).rows;
  }

  it('captures an ACTIVE hold and splits bill, fee and agent commission', async () => {
    const { walletId, paymentId, hold } = await createHold('100.00');
    const agentWalletId = await createWallet('AGENT');

    const captured = await holds.captureHold({
      paymentId,
      billAmount: '90.00',
      fee: '10.00',
      commission: '4.00',
      billerId: 'biller-1',
      agentWalletId,
      actorId: 'customer-1',
    });

    expect(captured).toMatchObject({ id: hold.id, status: 'CAPTURED', releasedAt: null });
    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({ available: '0.00', held: '0.00', total: '0.00' });
    await expect(ledger.getWalletBalance(agentWalletId)).resolves.toBe('4.00');
    const system = await rows(`SELECT system_key, wallet_type, id FROM wallet.wallets WHERE system_key IS NOT NULL ORDER BY system_key`);
    expect(system).toEqual(expect.arrayContaining([
      expect.objectContaining({ system_key: 'biller:biller-1', wallet_type: 'BILLER_CLEARING' }),
      expect.objectContaining({ system_key: 'platform:fee', wallet_type: 'PLATFORM_FEE' }),
    ]));
    const entries = await rows(`SELECT wallet_id, amount, bucket, entry_type FROM wallet.ledger_entries WHERE payment_id = $1 ORDER BY amount`, [paymentId]);
    expect(entries).toHaveLength(6); // 2 hold entries + 4 capture entries
    const audit = await rows(`SELECT action FROM audit.audit_log WHERE entity_id = $1 ORDER BY action`, [hold.id]);
    expect(audit).toEqual([{ action: 'wallet.hold.captured' }, { action: 'wallet.hold.succeeded' }]);
    const captureSum = await rows(`SELECT sum(e.amount)::numeric(19,2) AS total FROM wallet.ledger_entries e JOIN wallet.ledger_transactions t ON t.id = e.ledger_transaction_id WHERE t.reference = $1`, [`capture:${paymentId}`]);
    expect(captureSum[0]).toEqual({ total: '0.00' });
  });

  it('replays capture without adding ledger or audit rows', async () => {
    const { paymentId, hold } = await createHold('100.00');
    const input = { paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-replay', actorId: 'customer-1' };
    const first = await holds.captureHold(input);
    const replay = await holds.captureHold(input);
    expect(first).toEqual(replay);
    expect(await rows(`SELECT id FROM wallet.ledger_transactions WHERE reference = $1`, [`capture:${paymentId}`])).toHaveLength(1);
    expect(await rows(`SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'wallet.hold.captured'`, [hold.id])).toHaveLength(1);
  });

  it('rejects invalid capture splits before writing', async () => {
    const { paymentId, hold } = await createHold('100.00');
    await expect(holds.captureHold({ paymentId, billAmount: '90.00', fee: '9.00', commission: '0.00', billerId: 'biller-bad', actorId: 'customer-1' }))
      .rejects.toMatchObject({ code: 'HOLD_CAPTURE_AMOUNT_MISMATCH' });
    await expect(holds.captureHold({ paymentId, billAmount: '90.00', fee: '10.00', commission: '11.00', billerId: 'biller-bad', actorId: 'customer-1' }))
      .rejects.toMatchObject({ code: 'HOLD_COMMISSION_EXCEEDS_FEE' });
    expect(await rows(`SELECT id FROM wallet.ledger_transactions WHERE reference = $1`, [`capture:${paymentId}`])).toHaveLength(0);
    expect((await holds.getWalletBalances(hold.walletId)).held).toBe('100.00');
  });

  it('requires an existing agent wallet when commission is positive', async () => {
    const { paymentId } = await createHold('100.00');
    await expect(holds.captureHold({ paymentId, billAmount: '95.00', fee: '5.00', commission: '1.00', billerId: 'biller-agent', actorId: 'customer-1' }))
      .rejects.toMatchObject({ code: 'AGENT_WALLET_NOT_FOUND' });
  });

  it('restores available funds on release and replays release without new rows', async () => {
    const { walletId, paymentId, hold } = await createHold('250.00');
    const released = await holds.releaseHold({ paymentId, actorId: 'customer-1', reason: 'biller refused' });
    const replay = await holds.releaseHold({ paymentId, actorId: 'customer-1', reason: 'retry' });
    expect(released).toEqual(replay);
    expect(released).toMatchObject({ id: hold.id, status: 'RELEASED', capturedAt: null });
    await expect(holds.getWalletBalances(walletId)).resolves.toEqual({ available: '250.00', held: '0.00', total: '250.00' });
    expect(await rows(`SELECT id FROM wallet.ledger_transactions WHERE reference = $1`, [`release:${paymentId}`])).toHaveLength(1);
    expect(await rows(`SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'wallet.hold.released'`, [hold.id])).toHaveLength(1);
  });

  it('rejects capture after release and release after capture', async () => {
    const released = await createHold();
    await holds.releaseHold({ paymentId: released.paymentId, actorId: 'customer-1' });
    await expect(holds.captureHold({ paymentId: released.paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-x', actorId: 'customer-1' }))
      .rejects.toMatchObject({ code: 'HOLD_ALREADY_RELEASED' });

    const captured = await createHold();
    await holds.captureHold({ paymentId: captured.paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-y', actorId: 'customer-1' });
    await expect(holds.releaseHold({ paymentId: captured.paymentId, actorId: 'customer-1' }))
      .rejects.toMatchObject({ code: 'HOLD_ALREADY_CAPTURED' });
  });

  it('serializes concurrent capture and release so only one transition wins', async () => {
    const { paymentId } = await createHold();
    const outcomes = await Promise.allSettled([
      holds.captureHold({ paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-race', actorId: 'customer-1' }),
      holds.releaseHold({ paymentId, actorId: 'customer-1' }),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome.status === 'rejected')).toHaveLength(1);
    const [hold] = await rows(`SELECT status FROM wallet.holds WHERE payment_id = $1`, [paymentId]);
    expect(['CAPTURED', 'RELEASED']).toContain(hold.status);
  });

  it('serializes concurrent captures for one payment into one ledger transaction', async () => {
    const { paymentId, hold } = await createHold();
    const input = { paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-concurrent', actorId: 'customer-1' };
    const [first, second] = await Promise.all([holds.captureHold(input), holds.captureHold(input)]);
    expect(first.id).toBe(second.id);
    expect(await rows(`SELECT id FROM wallet.ledger_transactions WHERE reference = $1`, [`capture:${paymentId}`])).toHaveLength(1);
    expect(await rows(`SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'wallet.hold.captured'`, [hold.id])).toHaveLength(1);
  });

  it('credits two captures to the same biller wallet', async () => {
    const first = await createHold('100.00');
    const second = await createHold('100.00');
    const input = (paymentId: string) => ({ paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'shared-biller', actorId: 'customer-1' });
    await Promise.all([holds.captureHold(input(first.paymentId)), holds.captureHold(input(second.paymentId))]);
    const [biller] = await rows(`SELECT id FROM wallet.wallets WHERE system_key = 'biller:shared-biller'`);
    await expect(ledger.getWalletBalance(biller.id)).resolves.toBe('190.00');
  });

  it('omits zero fee and commission legs', async () => {
    const noFee = await createHold('95.00');
    const feeWalletsBefore = await rows(`SELECT id FROM wallet.wallets WHERE system_key = 'platform:fee'`);
    await holds.captureHold({ paymentId: noFee.paymentId, billAmount: '95.00', fee: '0.00', commission: '0.00', billerId: 'biller-no-fee', actorId: 'customer-1' });
    expect(await rows(`SELECT id FROM wallet.wallets WHERE system_key = 'platform:fee'`)).toHaveLength(feeWalletsBefore.length);
    const entries = await rows(`SELECT bucket, entry_type FROM wallet.ledger_entries WHERE payment_id = $1`, [noFee.paymentId]);
    expect(entries).toHaveLength(4); // hold pair + charge pair

    const noCommission = await createHold('100.00');
    await holds.captureHold({ paymentId: noCommission.paymentId, billAmount: '90.00', fee: '10.00', commission: '0.00', billerId: 'biller-no-commission', actorId: 'customer-1' });
    const captureEntries = await rows(`SELECT entry_type FROM wallet.ledger_entries e JOIN wallet.ledger_transactions t ON t.id = e.ledger_transaction_id WHERE t.reference = $1`, [`capture:${noCommission.paymentId}`]);
    expect(captureEntries.map((entry) => entry.entry_type)).not.toContain('COMMISSION');
  });

  it('rolls back capture and release changes when audit writes fail', async () => {
    const capture = await createHold();
    auditFails = true;
    try {
      await expect(holds.captureHold({ paymentId: capture.paymentId, billAmount: '95.00', fee: '5.00', commission: '0.00', billerId: 'biller-audit-fail', actorId: 'customer-1' }))
        .rejects.toThrow('audit store unavailable');
    } finally {
      auditFails = false;
    }
    expect((await holds.getWalletBalances(capture.walletId)).held).toBe('100.00');
    expect(await rows(`SELECT id FROM wallet.wallets WHERE system_key = 'biller:biller-audit-fail'`)).toHaveLength(0);

    const release = await createHold();
    auditFails = true;
    try {
      await expect(holds.releaseHold({ paymentId: release.paymentId, actorId: 'customer-1' }))
        .rejects.toThrow('audit store unavailable');
    } finally {
      auditFails = false;
    }
    expect((await holds.getWalletBalances(release.walletId)).held).toBe('100.00');
  });
});
