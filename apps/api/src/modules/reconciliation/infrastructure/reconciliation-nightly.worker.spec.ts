import { describe, expect, it, vi } from 'vitest';
import { ReconciliationNightlyWorker } from './reconciliation-nightly.worker.js';

describe('ReconciliationNightlyWorker', () => {
  it('publishes reconciliation.run for the previous business date after 2AM in timeZone and only once per day', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);

    const worker = new ReconciliationNightlyWorker(
      { publish } as never,
      { pollIntervalMs: 60_000, timeZone: 'Africa/Cairo' },
    );

    await worker.tick(new Date('2026-12-02T03:00:00.000Z'));
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith(
      '2026-12-01',
      'system:reconciliation-nightly',
    );

    // Same day tick should not publish again.
    await worker.tick(new Date('2026-12-02T04:00:00.000Z'));
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('does not publish before 2AM', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);

    const workerUtc = new ReconciliationNightlyWorker(
      { publish } as never,
      { pollIntervalMs: 60_000, timeZone: 'UTC' },
    );

    await workerUtc.tick(new Date('2026-12-02T01:59:00.000Z'));
    expect(publish).not.toHaveBeenCalled();
  });
});
