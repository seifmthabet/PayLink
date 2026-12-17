import { describe, expect, it, vi } from 'vitest';
import { ReconciliationNightlyWorker } from './reconciliation-nightly.worker.js';

describe('ReconciliationNightlyWorker', () => {
  it('runs reconcileDate for previous business date after 2AM in timeZone and only once per day', async () => {
    const reconcileDate = vi.fn().mockResolvedValue({
      businessDate: '2026-12-01',
      summary: {
        totalCompared: 0,
        matched: 0,
        differences: 0,
        statusMismatch: 0,
        amountMismatch: 0,
        missingAtBiller: 0,
        missingInPayLink: 0,
        supportFlagged: 0,
        failedButListed: 0,
      },
    });

    const worker = new ReconciliationNightlyWorker(
      { reconcileDate } as never,
      { pollIntervalMs: 60_000, timeZone: 'Africa/Cairo' },
    );

    // 2026-12-02 03:00Z is 2026-12-02 05:00 in Africa/Cairo (UTC+2 in winter? Cairo is UTC+2; but better to pick a clear time)
    await worker.tick(new Date('2026-12-02T03:00:00.000Z'));
    expect(reconcileDate).toHaveBeenCalledTimes(1);
    expect(reconcileDate).toHaveBeenCalledWith('2026-12-01', {
      actorId: 'system:reconciliation-nightly',
      actorType: 'SYSTEM',
    });

    // Same day tick should not run again
    await worker.tick(new Date('2026-12-02T04:00:00.000Z'));
    expect(reconcileDate).toHaveBeenCalledTimes(1);
  });

  it('does not run before 2AM', async () => {
    const reconcileDate = vi.fn().mockResolvedValue({
      businessDate: '2026-12-01',
      summary: {
        totalCompared: 0,
        matched: 0,
        differences: 0,
        statusMismatch: 0,
        amountMismatch: 0,
        missingAtBiller: 0,
        missingInPayLink: 0,
        supportFlagged: 0,
        failedButListed: 0,
      },
    });

    const worker = new ReconciliationNightlyWorker(
      { reconcileDate } as never,
      { pollIntervalMs: 60_000, timeZone: 'Africa/Cairo' },
    );

    // 2026-12-02 00:30Z is 2026-12-02 02:30? No: Africa/Cairo is typically UTC+2 (EET). 00:30Z = 02:30 local? 00:30+2 = 02:30. Let's be careful.
    // Easier: use UTC timeZone for test
    const workerUtc = new ReconciliationNightlyWorker(
      { reconcileDate } as never,
      { pollIntervalMs: 60_000, timeZone: 'UTC' },
    );

    await workerUtc.tick(new Date('2026-12-02T01:59:00.000Z'));
    expect(reconcileDate).not.toHaveBeenCalled();
  });
});
