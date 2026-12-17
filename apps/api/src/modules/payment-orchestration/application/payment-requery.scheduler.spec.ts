import type { Clock } from '@repo/shared-kernel';
import { QUEUES, type Envelope, type JobScheduler } from '@repo/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { BillerOutcomeLogger } from '../../payments/index.js';
import { PaymentRequeryScheduler } from './payment-requery.scheduler.js';
import type { PaymentRequeryJob } from './payment-requery.types.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function createHarness(
  schedule: JobScheduler['schedule'] = vi.fn().mockResolvedValue(undefined),
) {
  const clock: Clock = { now: vi.fn(() => NOW) };
  const logger: BillerOutcomeLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
  const scheduler: JobScheduler = { schedule };
  const service = new PaymentRequeryScheduler(
    scheduler,
    clock,
    [60_000, 300_000, 900_000],
    logger,
  );

  return { service, scheduler, clock, logger };
}

describe('PaymentRequeryScheduler', () => {
  it('schedules exactly three delayed attempts on payment.requery', async () => {
    const schedule = vi.fn().mockResolvedValue(undefined);
    const { service, clock } = createHarness(schedule);

    await service.schedule({ id: 'payment-1', reference: 'PAY-1' });

    expect(schedule).toHaveBeenCalledTimes(3);
    expect(schedule.mock.calls.map(([queue]) => queue)).toEqual([
      QUEUES.requery,
      QUEUES.requery,
      QUEUES.requery,
    ]);

    const jobs = schedule.mock.calls.map(
      ([, job]) => job as Envelope<PaymentRequeryJob>,
    );
    expect(jobs.map((job) => job.payload)).toEqual([
      { paymentId: 'payment-1', reference: 'PAY-1', attempt: 1 },
      { paymentId: 'payment-1', reference: 'PAY-1', attempt: 2 },
      { paymentId: 'payment-1', reference: 'PAY-1', attempt: 3 },
    ]);
    expect(jobs.map((job) => job.messageId)).toEqual([
      'payment-requery:payment-1:1',
      'payment-requery:payment-1:2',
      'payment-requery:payment-1:3',
    ]);
    expect(jobs.map((job) => job.occurredAt)).toEqual([
      NOW.toISOString(),
      NOW.toISOString(),
      NOW.toISOString(),
    ]);
    expect(clock.now).toHaveBeenCalledTimes(3);
    expect(
      schedule.mock.calls.map(([, , options]) => options),
    ).toEqual([
      { delayMs: 60_000, idempotencyKey: 'payment-requery:payment-1:1' },
      { delayMs: 300_000, idempotencyKey: 'payment-requery:payment-1:2' },
      { delayMs: 900_000, idempotencyKey: 'payment-requery:payment-1:3' },
    ]);
  });

  it('keeps scheduling the remaining attempts when one publish fails and logs the failure', async () => {
    const schedule = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('broker down'))
      .mockResolvedValueOnce(undefined);
    const { service, logger } = createHarness(schedule);

    await service.schedule({ id: 'payment-1', reference: 'PAY-1' });

    expect(schedule).toHaveBeenCalledTimes(3);
    expect(logger.error).toHaveBeenCalledWith(
      'payment.requery.schedule_failed',
      expect.objectContaining({
        paymentId: 'payment-1',
        reference: 'PAY-1',
        attempt: 2,
        delayMs: 300_000,
      }),
    );
  });
});
