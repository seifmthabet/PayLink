import { describe, expect, it, vi } from 'vitest';

import {
  SettingsService,
  type SettingView,
} from './settings.service.js';
import type {
  SettingRecord,
  SettingsRepositoryPort,
  SettingsTransactionPort,
} from './settings.port.js';

const NOW = new Date('2026-12-17T10:00:00.000Z');

function records(): SettingRecord[] {
  return [
    {
      key: 'fraud.basic_daily_limit',
      value: '5000.00',
      type: 'string',
      description: null,
      updatedAt: NOW,
      updatedBy: null,
    },
    {
      key: 'fraud.verified_daily_limit',
      value: '30000.00',
      type: 'string',
      description: null,
      updatedAt: NOW,
      updatedBy: null,
    },
    {
      key: 'fraud.minimum_payment_amount',
      value: '5.00',
      type: 'string',
      description: null,
      updatedAt: NOW,
      updatedBy: null,
    },
    {
      key: 'fraud.maximum_payment_amount',
      value: '10000.00',
      type: 'string',
      description: null,
      updatedAt: NOW,
      updatedBy: null,
    },
  ];
}

function createHarness() {
  const rows = records();
  const repository: SettingsRepositoryPort = {
    list: vi.fn(async () => rows),
    findByKeys: vi.fn(async () => rows),
    findByKeysForUpdate: vi.fn(async () => rows),
    update: vi.fn(async ({ key, value, type, updatedBy }) => {
      const row = rows.find((item) => item.key === key);
      if (!row) throw new Error('missing row');
      const updated = {
        ...row,
        value,
        type,
        updatedAt: NOW,
        updatedBy,
      };
      const index = rows.indexOf(row);
      rows[index] = updated;
      return updated;
    }),
  };
  const audit = { record: vi.fn(async () => undefined) };
  const transactions: SettingsTransactionPort = {
    run: vi.fn(async (work) =>
      work({ settings: repository, audit }),
    ),
  };
  return {
    service: new SettingsService(repository, transactions),
    repository,
    audit,
  };
}

describe('SettingsService', () => {
  it('updates a fraud setting and writes a transactional audit event', async () => {
    const harness = createHarness();

    const updated = await harness.service.update(
      'fraud.basic_daily_limit',
      '6000.00',
      'admin-1',
    );

    expect(updated).toMatchObject<Partial<SettingView>>({
      key: 'fraud.basic_daily_limit',
      value: '6000.00',
      type: 'string',
      updatedBy: 'admin-1',
    });
    expect(harness.audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'admin.setting.changed',
        entityId: 'fraud.basic_daily_limit',
        actorId: 'admin-1',
        actorType: 'ADMIN',
      }),
    );
  });

  it('rejects a minimum that exceeds the maximum', async () => {
    const harness = createHarness();

    await expect(
      harness.service.update(
        'fraud.minimum_payment_amount',
        '10001.00',
        'admin-1',
      ),
    ).rejects.toMatchObject({ code: 'FRAUD_SETTING_RANGE_INVALID' });
    expect(harness.repository.update).not.toHaveBeenCalled();
    expect(harness.audit.record).not.toHaveBeenCalled();
  });

  it('rejects non-positive monetary settings', async () => {
    const harness = createHarness();

    await expect(
      harness.service.update(
        'fraud.basic_daily_limit',
        '0',
        'admin-1',
      ),
    ).rejects.toMatchObject({ code: 'FRAUD_SETTING_INVALID' });
  });
});
