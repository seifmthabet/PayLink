import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Money, type Clock } from '@repo/shared-kernel';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import { Payment } from '../src/modules/payments/domain/payment.js';
import { PaymentTrigger } from '../src/modules/payments/domain/payment-trigger.js';
import { DrizzlePaymentCreationTransaction } from '../src/modules/payments/infrastructure/drizzle-payment-creation.transaction.js';
import {
  WalletHoldService,
  WalletLedgerService,
} from '../src/modules/wallets/index.js';
import { DrizzleWalletLedgerRepository } from '../src/modules/wallets/wallet-ledger/infrastructure/drizzle-wallet-ledger.repository.js';
import {
  startPostgresTestDatabase,
  type StartedPostgresTestDatabase,
} from './helpers/postgres-testcontainer.js';

class FixedClock implements Clock {
  constructor(private readonly instant: Date) {}

  now(): Date {
    return new Date(this.instant);
  }
}

const NOW = new Date('2026-12-17T10:00:00.000Z');
const clock = new FixedClock(NOW);

describe('payment creation transaction (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;
  let transactions: DrizzlePaymentCreationTransaction;
  let accountId: string;
  let walletId: string;
  let billerId: string;
  let serviceId: string;

  beforeAll(async () => {
    testDb = await startPostgresTestDatabase({
      migrationsFolder: resolve(import.meta.dirname, '../drizzle'),
    });

    const auditFactory = new DrizzleAuditTransactionFactory();
    const walletRepository = new DrizzleWalletLedgerRepository(
      testDb.db,
      auditFactory,
    );
    ledger = new WalletLedgerService(walletRepository);
    holds = new WalletHoldService(walletRepository);
    transactions = new DrizzlePaymentCreationTransaction(testDb.db, clock);

    accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email)
       VALUES ($1, 'customer', 'Creation Tx Customer', $2)`,
      [accountId, `${accountId}@example.test`],
    );
    walletId = (await ledger.createWalletForAccount(accountId)).id;
    await ledger.topUpWithCard({
      accountId,
      amount: '1000.00',
      actorId: accountId,
      idempotencyKey: `seed-${accountId}`,
    });

    const biller = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.billers (code, name, protocol, is_active)
       VALUES ('ELECTROCO', 'ElectroCo', 'REST_JSON', true)
       RETURNING id`,
    );
    billerId = biller.rows[0]!.id;
    const service = await testDb.pool.query<{ id: string }>(
      `INSERT INTO catalog.biller_services
         (biller_id, code, name, category, min_amount, max_amount, is_active)
       VALUES ($1, 'postpaid', 'Postpaid electricity', 'ELECTRICITY', 5.00, 500.00, true)
       RETURNING id`,
      [billerId],
    );
    serviceId = service.rows[0]!.id;
  });

  afterAll(async () => testDb?.stop());

  function newPayment(id = randomUUID()): Payment {
    return Payment.create(
      {
        id,
        reference: `PAY-${id}`,
        customerId: accountId,
        billerId,
        serviceId,
        amount: new Money('350.00', 'EGP'),
        fee: new Money('2.50', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        total: new Money('352.50', 'EGP'),
      },
      clock,
    );
  }

  async function runCreation(payment: Payment): Promise<void> {
    await transactions.run(async (tx) => {
      await tx.payments.create(payment);
      await holds.holdFunds(
        {
          paymentId: payment.id,
          walletId,
          amount: payment.total.toFixed(2),
          actorId: accountId,
          actorType: 'USER',
          correlationId: payment.id,
        },
        { transaction: tx.transaction },
      );
      expect(
        payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE)
          .applied,
      ).toBe(true);
      await tx.payments.save(payment, {
        version: 0,
        status: 'INITIATED',
      });
      expect(
        payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER).applied,
      ).toBe(true);
      await tx.payments.save(payment, {
        version: 1,
        status: 'FUNDS_HELD',
      });
    });
  }

  it('commits the payment, history, hold, ledger entries and audit together', async () => {
    const payment = newPayment();
    await runCreation(payment);

    const saved = await testDb.pool.query<{
      status: string;
      version: string;
      service_id: string | null;
    }>(
      `SELECT status, version, service_id FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(saved.rows).toEqual([
      { status: 'SENT_TO_BILLER', version: '2', service_id: serviceId },
    ]);

    const history = await testDb.pool.query<{
      payment_version: string;
      from_status: string;
      to_status: string;
    }>(
      `SELECT payment_version, from_status, to_status
       FROM payments.payment_history
       WHERE payment_id = $1
       ORDER BY payment_version`,
      [payment.id],
    );
    expect(history.rows).toEqual([
      {
        payment_version: '1',
        from_status: 'INITIATED',
        to_status: 'FUNDS_HELD',
      },
      {
        payment_version: '2',
        from_status: 'FUNDS_HELD',
        to_status: 'SENT_TO_BILLER',
      },
    ]);

    const hold = await testDb.pool.query<{ status: string; amount: string }>(
      `SELECT status, amount FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold.rows).toEqual([{ status: 'ACTIVE', amount: '352.50' }]);

    const ledgerRows = await testDb.pool.query(
      `SELECT le.id
       FROM wallet.ledger_entries le
       JOIN wallet.ledger_transactions lt ON lt.id = le.ledger_transaction_id
       WHERE lt.reference = $1`,
      [`hold:${payment.id}`],
    );
    expect(ledgerRows.rows).toHaveLength(2);

    const audit = await testDb.pool.query(
      `SELECT id FROM audit.audit_log
       WHERE action = 'wallet.hold.succeeded' AND correlation_id = $1`,
      [payment.id],
    );
    expect(audit.rows).toHaveLength(1);

    await expect(ledger.getWalletBalances(accountId)).resolves.toMatchObject({
      available: '647.50',
      held: '352.50',
      total: '1000.00',
    });
  });

  it('rolls back the payment, history, hold, ledger entries and audit together', async () => {
    const payment = newPayment();
    const before = await walletEntriesCount();

    await expect(
      transactions.run(async (tx) => {
        await tx.payments.create(payment);
        await holds.holdFunds(
          {
            paymentId: payment.id,
            walletId,
            amount: payment.total.toFixed(2),
            actorId: accountId,
            actorType: 'USER',
            correlationId: payment.id,
          },
          { transaction: tx.transaction },
        );
        expect(
          payment.apply(
            PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE,
          ).applied,
        ).toBe(true);
        await tx.payments.save(payment, {
          version: 0,
          status: 'INITIATED',
        });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    const persisted = await testDb.pool.query(
      `SELECT id FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(persisted.rows).toHaveLength(0);

    const history = await testDb.pool.query(
      `SELECT id FROM payments.payment_history WHERE payment_id = $1`,
      [payment.id],
    );
    expect(history.rows).toHaveLength(0);

    const hold = await testDb.pool.query(
      `SELECT id FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold.rows).toHaveLength(0);

    const ledgerRows = await testDb.pool.query(
      `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
      [`hold:${payment.id}`],
    );
    expect(ledgerRows.rows).toHaveLength(0);

    const audit = await testDb.pool.query(
      `SELECT id FROM audit.audit_log
       WHERE action = 'wallet.hold.succeeded' AND correlation_id = $1`,
      [payment.id],
    );
    expect(audit.rows).toHaveLength(0);

    expect(await walletEntriesCount()).toBe(before);
  });


  it('binds a provisional idempotency response atomically and rolls it back on failure', async () => {
    const seedKey = async (key: string): Promise<void> => {
      await testDb.pool.query(
        `INSERT INTO idempotency_keys
           (id, user_id, key, request_hash, state, locked_until, expires_at, created_at, updated_at)
         VALUES ($1, $2, $3, 'hash-1', 'IN_PROGRESS', $4, $5, $4, $4)`,
        [
          randomUUID(),
          accountId,
          key,
          new Date(NOW.getTime() + 60_000),
          new Date(NOW.getTime() + 86_400_000),
        ],
      );
    };

    const committedKey = `pending-${randomUUID()}`;
    await seedKey(committedKey);
    const committed = newPayment();
    await transactions.run(async (tx) => {
      await tx.payments.create(committed);
      await tx.idempotency.savePendingResponse({
        userId: accountId,
        key: committedKey,
        requestHash: 'hash-1',
        response: { status: 202, body: { status: 'UNKNOWN' } },
        now: NOW,
      });
    });

    const committedRow = await testDb.pool.query<{
      state: string;
      response_status: number;
      response_body: { status: string };
    }>(
      `SELECT state, response_status, response_body
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [accountId, committedKey],
    );
    expect(committedRow.rows).toEqual([
      {
        state: 'IN_PROGRESS',
        response_status: 202,
        response_body: { status: 'UNKNOWN' },
      },
    ]);

    const rolledBackKey = `pending-${randomUUID()}`;
    await seedKey(rolledBackKey);
    const rolledBack = newPayment();
    await expect(
      transactions.run(async (tx) => {
        await tx.payments.create(rolledBack);
        await tx.idempotency.savePendingResponse({
          userId: accountId,
          key: rolledBackKey,
          requestHash: 'hash-1',
          response: { status: 202, body: { status: 'UNKNOWN' } },
          now: NOW,
        });
        throw new Error('rollback provisional');
      }),
    ).rejects.toThrow('rollback provisional');

    const rolledBackRow = await testDb.pool.query<{
      response_status: number | null;
    }>(
      `SELECT response_status FROM idempotency_keys
       WHERE user_id = $1 AND key = $2`,
      [accountId, rolledBackKey],
    );
    expect(rolledBackRow.rows).toEqual([{ response_status: null }]);
    const rolledBackPayment = await testDb.pool.query(
      `SELECT id FROM payments.payment WHERE id = $1`,
      [rolledBack.id],
    );
    expect(rolledBackPayment.rows).toHaveLength(0);
  });

  async function walletEntriesCount(): Promise<number> {
    const result = await testDb.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM wallet.ledger_entries
       WHERE wallet_id = $1`,
      [walletId],
    );
    return Number(result.rows[0]!.count);
  }
});
