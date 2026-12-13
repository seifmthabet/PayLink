import { describe, expect, it, vi } from 'vitest';
import type { Clock } from '@repo/shared-kernel';
import { AdminReconciliationController } from './admin-reconciliation.controller.js';
import { ReconciliationRunTriggerService } from '../application/reconciliation-run-trigger.service.js';
import { Role } from '../../../common/auth/roles.enum.js';

describe('AdminReconciliationController', () => {
  it('publishes the selected date with the authenticated admin as initiator', async () => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const clock: Clock = {
      now: () => new Date('2026-12-13T23:00:00.000Z'),
    };
    const controller = new AdminReconciliationController(
      new ReconciliationRunTriggerService({ publish }, clock),
    );

    await expect(
      controller.run(
        { businessDate: '2026-12-12' },
        { id: 'admin-1', role: Role.Admin },
      ),
    ).resolves.toMatchObject({
      businessDate: '2026-12-12',
      status: 'accepted',
    });

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'reconciliation.run',
        payload: {
          businessDate: '2026-12-12',
          initiatedBy: 'ADMIN',
          actorId: 'admin-1',
        },
      }),
    );
  });
});
