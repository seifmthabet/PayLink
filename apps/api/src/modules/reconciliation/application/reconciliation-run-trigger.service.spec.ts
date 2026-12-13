import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '@repo/shared-kernel';
import { ReconciliationRunTriggerService } from './reconciliation-run-trigger.service.js';
import type { ReconciliationRunPublisher } from './reconciliation-run.port.js';

const now = new Date('2026-12-13T23:00:00.000Z');

describe('ReconciliationRunTriggerService', () => {
  it('publishes a stable nightly event for the requested business date', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const publisher: ReconciliationRunPublisher = { publish };
    const clock: Clock = { now: () => now };
    const trigger = new ReconciliationRunTriggerService(publisher, clock);

    await expect(
      trigger.trigger({
        businessDate: '2026-12-12',
        initiatedBy: 'SCHEDULED',
      }),
    ).resolves.toEqual({
      messageId: 'reconciliation.run:2026-12-12',
      businessDate: '2026-12-12',
      status: 'accepted',
    });

    expect(publish).toHaveBeenCalledWith({
      messageId: 'reconciliation.run:2026-12-12',
      type: 'reconciliation.run',
      version: 1,
      occurredAt: now.toISOString(),
      payload: {
        businessDate: '2026-12-12',
        initiatedBy: 'SCHEDULED',
      },
    });
  });

  it('uses a distinct message identity for each manual admin run', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const trigger = new ReconciliationRunTriggerService(
      { publish },
      { now: () => now },
    );

    const first = await trigger.trigger({
      businessDate: '2026-12-12',
      initiatedBy: 'ADMIN',
      actorId: 'admin-1',
    });
    const second = await trigger.trigger({
      businessDate: '2026-12-12',
      initiatedBy: 'ADMIN',
      actorId: 'admin-1',
    });

    expect(first.messageId).not.toBe(second.messageId);
    expect(first.messageId).toMatch(/^reconciliation\.run:admin:/);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('does not acknowledge a trigger when event publication fails', async () => {
    const trigger = new ReconciliationRunTriggerService(
      { publish: vi.fn().mockRejectedValue(new Error('broker unavailable')) },
      { now: () => now },
    );

    await expect(
      trigger.trigger({
        businessDate: '2026-12-12',
        initiatedBy: 'ADMIN',
        actorId: 'admin-1',
      }),
    ).rejects.toThrow('broker unavailable');
  });
});
