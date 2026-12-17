import { eq, inArray } from 'drizzle-orm';

import type { Database, DatabaseExecutor } from '../../../database/index.js';
import type {
  SettingRecord,
  SettingsRepositoryPort,
} from '../application/settings.port.js';
import { systemSettings } from './settings.schema.js';

export class DrizzleSettingsRepository implements SettingsRepositoryPort {
  constructor(
    private readonly db: Database | DatabaseExecutor,
  ) {}

  async list(): Promise<SettingRecord[]> {
    const rows = await this.db.select().from(systemSettings);
    return rows.map(toRecord);
  }

  async findByKeys(keys: readonly string[]): Promise<SettingRecord[]> {
    if (keys.length === 0) return [];
    const rows = await this.db
      .select()
      .from(systemSettings)
      .where(inArray(systemSettings.key, [...keys]));
    return rows.map(toRecord);
  }

  async findByKeysForUpdate(
    keys: readonly string[],
  ): Promise<SettingRecord[]> {
    if (keys.length === 0) return [];
    const rows = await this.db
      .select()
      .from(systemSettings)
      .where(inArray(systemSettings.key, [...keys]))
      .orderBy(systemSettings.key)
      .for('update');
    return rows.map(toRecord);
  }

  async update(input: {
    readonly key: string;
    readonly value: string;
    readonly type: SettingRecord['type'];
    readonly updatedBy: string;
  }): Promise<SettingRecord> {
    const [row] = await this.db
      .update(systemSettings)
      .set({
        value: input.value,
        type: input.type,
        updatedAt: new Date(),
        updatedBy: input.updatedBy,
      })
      .where(eq(systemSettings.key, input.key))
      .returning();

    if (!row) {
      throw new Error(`Setting "${input.key}" disappeared during update.`);
    }
    return toRecord(row);
  }
}

function toRecord(row: typeof systemSettings.$inferSelect): SettingRecord {
  return {
    key: row.key,
    value: row.value,
    type: row.type as SettingRecord['type'],
    description: row.description,
    updatedAt: row.updatedAt,
    updatedBy: row.updatedBy,
  };
}
