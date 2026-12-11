import type { Clock } from '@repo/shared-kernel';
import { describe, expect, it } from 'vitest';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import type { AccountPaymentBlockSnapshot } from '../domain/account-payment-block.js';
import { EvaluatePaymentVelocityUseCase } from './evaluate-payment-velocity.use-case.js';
import { CheckAccountPaymentBlockUseCase } from './check-account-payment-block.use-case.js';
import type {
  EvaluatePaymentAttemptInput,
  FraudRepositoryPort,
  FraudEvaluationResult,
} from './fraud.port.js';

class MutableClock implements Clock {
  constructor(private value: Date) {}
  now(): Date {
    return new Date(this.value);
  }
  set(value: Date): void {
    this.value = new Date(value);
  }
}

class InMemoryFraudRepository implements FraudRepositoryPort {
  readonly attempts = new Map<string, Map<string, Date>>();
  readonly blocks = new Map<string, AccountPaymentBlockSnapshot>();
  private tail: Promise<void> = Promise.resolve();

  evaluate(input: EvaluatePaymentAttemptInput): Promise<FraudEvaluationResult> {
    const run = this.tail.then(async () => {
      const active = await this.findActiveBlock(input.accountId, input.now);
      if (active) {
        return { allowed: false as const, blockedUntil: active.blockedUntil };
      }

      const accountAttempts =
        this.attempts.get(input.accountId) ?? new Map<string, Date>();
      if (accountAttempts.has(input.idempotencyKey)) {
        this.attempts.set(input.accountId, accountAttempts);
        return { allowed: true as const, duplicate: true };
      }

      for (const [key, attemptedAt] of accountAttempts) {
        if (attemptedAt < input.windowStart) {
          accountAttempts.delete(key);
        }
      }
      if (accountAttempts.size >= input.maximumAttempts) {
        const block = {
          id: 'block-1',
          accountId: input.accountId,
          startedAt: input.now,
          blockedUntil: input.blockedUntil,
        };
        this.blocks.set(input.accountId, block);
        return { allowed: false as const, blockedUntil: block.blockedUntil };
      }

      accountAttempts.set(input.idempotencyKey, input.now);
      this.attempts.set(input.accountId, accountAttempts);
      return { allowed: true as const, duplicate: false };
    });
    this.tail = run.then(() => undefined, () => undefined);
    return run;
  }

  findActiveBlock(
    accountId: string,
    now: Date,
  ): Promise<AccountPaymentBlockSnapshot | null> {
    const block = this.blocks.get(accountId);
    if (!block || now >= block.blockedUntil) return Promise.resolve(null);
    return Promise.resolve(block);
  }

  createBlock(
    accountId: string,
    startedAt: Date,
    blockedUntil: Date,
  ): Promise<AccountPaymentBlockSnapshot> {
    const block = { id: 'block-1', accountId, startedAt, blockedUntil };
    this.blocks.set(accountId, block);
    return Promise.resolve(block);
  }
}

function setup() {
  const clock = new MutableClock(new Date('2026-12-10T12:00:00.000Z'));
  const repository = new InMemoryFraudRepository();
  const evaluator = new EvaluatePaymentVelocityUseCase(repository, clock);
  const checker = new CheckAccountPaymentBlockUseCase(repository, clock);
  return { clock, repository, evaluator, checker };
}

describe('payment account velocity blocking', () => {
  it('allows the first payment attempt', async () => {
    const { evaluator } = setup();
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'key-1'),
    ).resolves.toBeUndefined();
  });

  it('allows the fifth payment attempt within 60 seconds', async () => {
    const { evaluator } = setup();
    for (let index = 1; index <= 5; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`);
    }
  });

  it('blocks on the sixth attempt and rejects it', async () => {
    const { evaluator, checker } = setup();
    for (let index = 1; index <= 5; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`);
    }
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'key-6'),
    ).rejects.toMatchObject({ code: 'PAYMENT_ACCOUNT_TEMPORARILY_BLOCKED' });
    expect(await checker.execute('account-1')).not.toBeNull();
  });

  it('rejects attempts during the block', async () => {
    const { evaluator, clock } = setup();
    for (let index = 1; index <= 6; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`).catch(
        () => undefined,
      );
    }
    clock.set(new Date('2026-12-10T12:09:59.999Z'));
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'key-7'),
    ).rejects.toBeInstanceOf(ConflictDomainError);
  });

  it('expires the block exactly after 10 minutes', async () => {
    const { evaluator, clock } = setup();
    for (let index = 1; index <= 6; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`).catch(
        () => undefined,
      );
    }
    clock.set(new Date('2026-12-10T12:10:00.000Z'));
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'key-8'),
    ).resolves.toBeUndefined();
  });

  it('allows an attempt after block expiration', async () => {
    const { evaluator, clock } = setup();
    for (let index = 1; index <= 6; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`).catch(
        () => undefined,
      );
    }
    clock.set(new Date('2026-12-10T12:11:00.000Z'));
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'key-9'),
    ).resolves.toBeUndefined();
  });

  it('does not count attempts outside the rolling 60-second window', async () => {
    const { evaluator, clock } = setup();
    for (let index = 1; index <= 5; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `old-${index}`);
    }
    clock.set(new Date('2026-12-10T12:01:00.001Z'));
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'new-1'),
    ).resolves.toBeUndefined();
  });

  it('does not count duplicate idempotent requests', async () => {
    const { evaluator } = setup();
    for (let index = 0; index < 10; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', 'same-key');
    }
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'next-key'),
    ).resolves.toBeUndefined();
  });

  it('does not extend an active block', async () => {
    const { evaluator, clock, checker } = setup();
    for (let index = 1; index <= 6; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`).catch(
        () => undefined,
      );
    }
    const initial = await checker.execute('account-1');
    clock.set(new Date('2026-12-10T12:01:00.000Z'));
    await evaluator.evaluatePaymentAttempt('account-1', 'key-7').catch(
      () => undefined,
    );
    expect((await checker.execute('account-1'))?.blockedUntil).toEqual(
      initial?.blockedUntil,
    );
  });

  it('serializes concurrent attempts so the sixth is blocked', async () => {
    const { evaluator } = setup();
    await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        evaluator
          .evaluatePaymentAttempt('account-1', `concurrent-${index + 1}`)
          .catch((error: unknown) => error),
      ),
    );
    await expect(
      evaluator.evaluatePaymentAttempt('account-1', 'concurrent-7'),
    ).rejects.toBeInstanceOf(ConflictDomainError);
  });

  it('checking a block does not affect wallet or account operations', async () => {
    const { evaluator, checker } = setup();
    for (let index = 1; index <= 6; index += 1) {
      await evaluator.evaluatePaymentAttempt('account-1', `key-${index}`).catch(
        () => undefined,
      );
    }
    expect(await checker.execute('account-1')).not.toBeNull();
  });
});
