import { SchedulerRegistry } from '@nestjs/schedule';
import type { Clock } from '@repo/shared-kernel';
import { describe, expect, it, vi } from 'vitest';
import { ReconciliationRunTriggerService } from '../application/reconciliation-run-trigger.service.js';
import { NightlyReconciliationCron } from './nightly-reconciliation.cron.js';

describe('NightlyReconciliationCron', () => {
  it('triggers the previous business date based on TZ_BUSINESS', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const clock: Clock = {
      now: () => new Date('2026-12-13T23:30:00.000Z'),
    };
    const triggers = new ReconciliationRunTriggerService({ publish }, clock);
    const scheduler = new SchedulerRegistry();
    const cron = new NightlyReconciliationCron(
      scheduler,
      triggers,
      { timeZone: 'Africa/Cairo', pollIntervalMs: 60_000 },
      clock,
    );

    await cron.runOnce();

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        messageId: 'reconciliation.run:2026-12-13',
        payload: {
          businessDate: '2026-12-13',
          initiatedBy: 'SCHEDULED',
        },
      }),
    );

    cron.onApplicationBootstrap();
    const job = scheduler.getCronJob('reconciliation-nightly-run');
    expect(job.cronTime.source).toBe('0 1 * * *');
    expect(job.cronTime.timeZone).toBe('Africa/Cairo');
    cron.onApplicationShutdown();
    expect(scheduler.doesExist('cron', 'reconciliation-nightly-run')).toBe(
      false,
    );
  });
});
