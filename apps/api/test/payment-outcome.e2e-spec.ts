import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import type { PaymentOutcome, PaymentStatus } from '@repo/contracts';
import { Money, type Clock } from '@repo/shared-kernel';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AuditTransactionFactory } from '../src/modules/audit/index.js';
import { DrizzleAudit } from '../src/modules/audit/infrastructure/drizzle-audit.adapter.js';
import { DrizzleAuditTransactionFactory } from '../src/modules/audit/infrastructure/drizzle-audit-transaction.factory.js';
import type { DatabaseExecutor } from '../src/database/index.js';
import { DrizzleOutboxStore } from '../src/modules/outbox/infrastructure/drizzle-outbox.store.js';
import { BillerOutcomeHandler } from '../src/modules/payments/application/biller-outcome.handler.js';
import type { BillerOutcomeLogger } from '../src/modules/payments/application/biller-outcome.port.js';
import { Payment } from '../src/modules/payments/domain/payment.js';
import type { PaymentProps } from '../src/modules/payments/domain/payment.js';
import { PaymentTrigger } from '../src/modules/payments/domain/payment-trigger.js';
import { DrizzlePaymentOutcomeTransaction } from '../src/modules/payments/infrastructure/drizzle-payment-outcome.transaction.js';
import { DrizzlePaymentRepository } from '../src/modules/payments/infrastructure/drizzle-payment.repository.js';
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

class SilentOutcomeLogger implements BillerOutcomeLogger {
  readonly entries: Array<Record<string, unknown>> = [];

  info(_message: string, context: Record<string, unknown>): void {
    this.entries.push(context);
  }

  warn(_message: string, context: Record<string, unknown>): void {
    this.entries.push(context);
  }

  error(_message: string, context: Record<string, unknown>): void {
    this.entries.push(context);
  }
}

const NOW = new Date('2026-12-07T10:00:00.000Z');
const clock = new FixedClock(NOW);

describe('biller outcome handler (PostgreSQL)', () => {
  let testDb: StartedPostgresTestDatabase;
  let ledger: WalletLedgerService;
  let holds: WalletHoldService;
  let payments: DrizzlePaymentRepository;
  let handler: BillerOutcomeHandler;
  let agentWalletId: string;
  let auditFails = false;

  const passingAuditFactory = new DrizzleAuditTransactionFactory();
  const flippingAuditFactory: AuditTransactionFactory = {
    forTransaction(transaction: unknown) {
      const real = new DrizzleAudit(transaction as DatabaseExecutor);
      return {
        async record(event) {
          if (auditFails && event.action === 'payment.outcome.applied') {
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

    const walletRepository = new DrizzleWalletLedgerRepository(
      testDb.db,
      passingAuditFactory,
    );
    ledger = new WalletLedgerService(walletRepository);
    holds = new WalletHoldService(walletRepository);
    payments = new DrizzlePaymentRepository(testDb.db, clock);

    const outbox = new DrizzleOutboxStore(testDb.db);
    const transactions = new DrizzlePaymentOutcomeTransaction(
      testDb.db,
      flippingAuditFactory,
      outbox,
      clock,
    );
    handler = new BillerOutcomeHandler(
      transactions,
      holds,
      new SilentOutcomeLogger(),
      clock,
    );

    agentWalletId = (await createWallet('AGENT')).walletId;
  });

  afterAll(async () => testDb?.stop());

  async function createWallet(type: 'CUSTOMER' | 'AGENT' = 'CUSTOMER') {
    const accountId = randomUUID();
    await testDb.pool.query(
      `INSERT INTO accounts.account (id, role, name, email) VALUES ($1, $2, 'Test User', $3)`,
      [
        accountId,
        type === 'AGENT' ? 'agent' : 'customer',
        `${accountId}@example.test`,
      ],
    );
    const wallet = await ledger.createWalletForAccount(accountId);
    if (type === 'AGENT') {
      await testDb.pool.query(
        `UPDATE wallet.wallets SET wallet_type = 'AGENT' WHERE id = $1`,
        [wallet.id],
      );
    }
    return { accountId, walletId: wallet.id };
  }

  async function createFundedWallet(amount = '1000.00') {
    const wallet = await createWallet();
    const fundingWallet = await createWallet();
    await ledger.createLedgerTransaction({
      reference: randomUUID(),
      entries: [
        { walletId: wallet.walletId, amount },
        { walletId: fundingWallet.walletId, amount: `-${amount}` },
      ],
    });
    return wallet;
  }

  function paymentProps(
    status: PaymentStatus,
    customerId: string,
  ): PaymentProps {
    return {
      id: randomUUID(),
      reference: `PAY-${randomUUID()}`,
      customerId,
      billerId: 'biller-e2e',
      amount: new Money('90.00', 'EGP'),
      fee: new Money('10.00', 'EGP'),
      commission: new Money('4.00', 'EGP'),
      total: new Money('100.00', 'EGP'),
      agentWalletId,
      billerReference: 'biller-ref-e2e',
    };
  }

  async function seedPayment(status: PaymentStatus) {
    const funded = await createFundedWallet('100.00');
    const payment = Payment.create(
      paymentProps(status, funded.accountId),
      clock,
    );

    if (status !== 'INITIATED') {
      payment.apply(PaymentTrigger.FRAUD_CHECKS_PASSED_AND_FUNDS_AVAILABLE);
    }
    if (
      status === 'SENT_TO_BILLER' ||
      status === 'UNKNOWN' ||
      status === 'FAILED' ||
      status === 'COMPLETED' ||
      status === 'REFUNDED'
    ) {
      payment.apply(PaymentTrigger.REQUEST_SENT_TO_BILLER);
    }
    if (status === 'UNKNOWN') {
      payment.apply(PaymentTrigger.BILLER_TIMEOUT);
    }
    if (status === 'FAILED' || status === 'REFUNDED') {
      payment.apply(PaymentTrigger.BILLER_REFUSED, {
        failureReason: 'already failed',
      });
    }
    if (status === 'REFUNDED') {
      payment.apply(PaymentTrigger.HOLD_RELEASED);
    }
    if (status === 'COMPLETED') {
      payment.apply(PaymentTrigger.BILLER_CONFIRMED);
    }

    await payments.create(payment);
    await holds.holdFunds({
      paymentId: payment.id,
      walletId: funded.walletId,
      amount: '100.00',
      actorId: 'customer-1',
    });

    return { payment, wallet: funded };
  }

  async function rows(query: string, values: unknown[] = []) {
    return (await testDb.pool.query(query, values)).rows;
  }

  function outcome(
    payment: Payment,
    status: PaymentOutcome['status'],
    overrides: Partial<PaymentOutcome> = {},
  ): PaymentOutcome {
    return {
      paymentId: payment.id,
      reference: payment.reference,
      status,
      actorId: 'customer-1',
      ...overrides,
    };
  }

  it('captures the hold, completes the payment and enqueues one event', async () => {
    const { payment, wallet } = await seedPayment('SENT_TO_BILLER');

    const result = await handler.applyBillerOutcome(
      outcome(payment, 'COMPLETED', {
        metadata: { billerReference: 'callback-ref-1' },
      }),
    );

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      reason: 'COMPLETED',
      previousStatus: 'SENT_TO_BILLER',
      currentStatus: 'COMPLETED',
      version: 3,
    });

    const [row] = await rows(
      `SELECT status, version, biller_reference FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(row).toEqual({
      status: 'COMPLETED',
      version: '3',
      biller_reference: 'callback-ref-1',
    });

    const [hold] = await rows(
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold).toEqual({ status: 'CAPTURED' });
    await expect(holds.getWalletBalances(wallet.walletId)).resolves.toEqual({
      available: '0.00',
      held: '0.00',
      total: '0.00',
    });
    await expect(ledger.getWalletBalance(agentWalletId)).resolves.toBe('4.00');

    const events = await rows(
      `SELECT type, payload FROM messaging.outbox_messages WHERE message_id = $1`,
      [`payment-completed:${payment.id}`],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'payment.completed',
      payload: {
        paymentId: payment.id,
        total: '100.00',
        billerReference: 'callback-ref-1',
      },
    });

    const audit = await rows(
      `SELECT action FROM audit.audit_log WHERE entity_id = $1 ORDER BY action`,
      [payment.id],
    );
    expect(audit.map((entry) => entry.action)).toContain(
      'payment.outcome.applied',
    );
  });

  it('ignores a duplicate completion and never charges twice', async () => {
    const { payment } = await seedPayment('SENT_TO_BILLER');

    const first = await handler.applyBillerOutcome(
      outcome(payment, 'COMPLETED'),
    );
    const second = await handler.applyBillerOutcome(
      outcome(payment, 'COMPLETED'),
    );

    expect(first).toMatchObject({ disposition: 'APPLIED' });
    expect(second).toMatchObject({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });
    expect(
      await rows(
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [payment.id],
      ),
    ).toHaveLength(1);
  });

  it('fails and refunds a SENT_TO_BILLER payment in one final state', async () => {
    const { payment, wallet } = await seedPayment('SENT_TO_BILLER');

    const result = await handler.applyBillerOutcome(
      outcome(payment, 'FAILED', { reason: 'biller refused' }),
    );

    expect(result).toMatchObject({
      disposition: 'APPLIED',
      reason: 'REFUNDED',
      currentStatus: 'REFUNDED',
      version: 4,
      appliedTransitions: 2,
    });

    const [row] = await rows(
      `SELECT status, version, failure_reason FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(row).toEqual({
      status: 'REFUNDED',
      version: '4',
      failure_reason: 'biller refused',
    });

    const [hold] = await rows(
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold).toEqual({ status: 'RELEASED' });
    await expect(holds.getWalletBalances(wallet.walletId)).resolves.toEqual({
      available: '100.00',
      held: '0.00',
      total: '100.00',
    });

    const history = await rows(
      `SELECT to_status FROM payments.payment_history WHERE payment_id = $1 ORDER BY payment_version`,
      [payment.id],
    );
    expect(history.slice(-2)).toEqual([
      { to_status: 'FAILED' },
      { to_status: 'REFUNDED' },
    ]);

    const events = await rows(
      `SELECT type, payload FROM messaging.outbox_messages WHERE message_id = $1`,
      [`payment-failed:${payment.id}`],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'payment.failed',
      payload: { reason: 'biller refused' },
    });
  });

  it('recovers UNKNOWN to COMPLETED and to REFUNDED', async () => {
    const completed = await seedPayment('UNKNOWN');
    const completedResult = await handler.applyBillerOutcome(
      outcome(completed.payment, 'COMPLETED'),
    );
    expect(completedResult).toMatchObject({
      disposition: 'APPLIED',
      previousStatus: 'UNKNOWN',
      currentStatus: 'COMPLETED',
      version: 4,
    });

    const failed = await seedPayment('UNKNOWN');
    const failedResult = await handler.applyBillerOutcome(
      outcome(failed.payment, 'FAILED', { reason: 'not found at biller' }),
    );
    expect(failedResult).toMatchObject({
      disposition: 'APPLIED',
      previousStatus: 'UNKNOWN',
      currentStatus: 'REFUNDED',
      version: 5,
    });
  });

  it('rejects a biller outcome on a durable FAILED row', async () => {
    const { payment } = await seedPayment('FAILED');

    const result = await handler.applyBillerOutcome(outcome(payment, 'FAILED'));

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
      currentStatus: 'FAILED',
    });
    const [row] = await rows(
      `SELECT status FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(row).toEqual({ status: 'FAILED' });
    const [hold] = await rows(
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold).toEqual({ status: 'ACTIVE' });
  });

  it('rejects a missing payment without throwing', async () => {
    const result = await handler.applyBillerOutcome({
      paymentId: randomUUID(),
      reference: 'missing-payment',
      status: 'COMPLETED',
    });

    expect(result).toMatchObject({
      disposition: 'REJECTED',
      reason: 'NOT_FOUND',
    });
  });

  it('treats an incoming UNKNOWN outcome as a no-op', async () => {
    const { payment } = await seedPayment('SENT_TO_BILLER');

    const result = await handler.applyBillerOutcome(
      outcome(payment, 'UNKNOWN'),
    );

    expect(result).toMatchObject({
      disposition: 'IGNORED',
      reason: 'STILL_PENDING',
    });
    const [row] = await rows(
      `SELECT status, version FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(row).toEqual({ status: 'SENT_TO_BILLER', version: '2' });
  });

  it('serializes concurrent duplicate callbacks into one capture', async () => {
    const { payment } = await seedPayment('SENT_TO_BILLER');

    const results = await Promise.all([
      handler.applyBillerOutcome(outcome(payment, 'COMPLETED')),
      handler.applyBillerOutcome(outcome(payment, 'COMPLETED')),
    ]);

    expect(
      results.filter((result) => result.disposition === 'APPLIED'),
    ).toHaveLength(1);
    expect(
      results.filter(
        (result) =>
          result.disposition === 'IGNORED' && result.reason === 'DUPLICATE',
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [payment.id],
      ),
    ).toHaveLength(1);
  });

  it('claims concurrent TopUpNet callback identities with one settlement', async () => {
    const { payment } = await seedPayment('SENT_TO_BILLER');
    const callbackOutcome = outcome(payment, 'COMPLETED', {
      source: 'CALLBACK',
      metadata: { billerReference: 'TN-E2E-1' },
    });
    const callback = {
      billerCode: 'TOPUPNET',
      externalReference: 'TN-E2E-1',
      status: 'COMPLETED',
      paymentId: payment.id,
    };

    const results = await Promise.all([
      handler.applyBillerCallback(callbackOutcome, callback),
      handler.applyBillerCallback(callbackOutcome, callback),
    ]);

    expect(
      results.filter((result) => result.disposition === 'APPLIED'),
    ).toHaveLength(1);
    expect(
      results.filter(
        (result) =>
          result.disposition === 'IGNORED' && result.reason === 'DUPLICATE',
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM payments.biller_callback_events WHERE biller_code = $1 AND external_reference = $2 AND status = $3`,
        ['TOPUPNET', 'TN-E2E-1', 'COMPLETED'],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${payment.id}`],
      ),
    ).toHaveLength(1);
    expect(
      await rows(
        `SELECT id FROM audit.audit_log WHERE entity_id = $1 AND action = 'payment.outcome.applied'`,
        [payment.id],
      ),
    ).toHaveLength(1);
  });

  it('rolls back the payment, hold, ledger and outbox when audit fails', async () => {
    const { payment, wallet } = await seedPayment('SENT_TO_BILLER');
    auditFails = true;

    try {
      await expect(
        handler.applyBillerOutcome(outcome(payment, 'COMPLETED')),
      ).rejects.toThrow('audit store unavailable');
    } finally {
      auditFails = false;
    }

    const [row] = await rows(
      `SELECT status, version FROM payments.payment WHERE id = $1`,
      [payment.id],
    );
    expect(row).toEqual({ status: 'SENT_TO_BILLER', version: '2' });
    const [hold] = await rows(
      `SELECT status FROM wallet.holds WHERE payment_id = $1`,
      [payment.id],
    );
    expect(hold).toEqual({ status: 'ACTIVE' });
    await expect(holds.getWalletBalances(wallet.walletId)).resolves.toEqual({
      available: '0.00',
      held: '100.00',
      total: '100.00',
    });
    expect(
      await rows(
        `SELECT id FROM wallet.ledger_transactions WHERE reference = $1`,
        [`capture:${payment.id}`],
      ),
    ).toHaveLength(0);
    expect(
      await rows(
        `SELECT id FROM messaging.outbox_messages WHERE message_id = $1`,
        [`payment-completed:${payment.id}`],
      ),
    ).toHaveLength(0);
  });
});
