import { describe, expect, it, vi } from 'vitest';
import type { Database } from '../../../database/index.js';
import { DrizzleProcessedMessageStore } from './drizzle-processed-message.store.js';
import { processedMessages } from './processed-messages.schema.js';

function createMockDb(insertedRows: Array<{ id: string }>) {
  const returning = vi.fn().mockResolvedValue(insertedRows);
  const onConflictDoNothing = vi.fn().mockReturnValue({ returning });
  const values = vi.fn().mockReturnValue({ onConflictDoNothing });
  const insert = vi.fn().mockReturnValue({ values });

  const tx = {
    insert,
    select: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };

  const transaction = vi.fn(
    async <T>(callback: (trx: typeof tx) => Promise<T>) => callback(tx),
  );

  return {
    db: { transaction } as unknown as Database,
    tx,
    transaction,
    insert,
    values,
    onConflictDoNothing,
    returning,
  };
}

describe('DrizzleProcessedMessageStore', () => {
  it('records (consumerName, messageId) and executes work inside the same transaction for new messages', async () => {
    const mock = createMockDb([{ id: 'pm-1' }]);
    const store = new DrizzleProcessedMessageStore(mock.db);
    const work = vi.fn(async (tx: unknown) => {
      expect(tx).toBe(mock.tx);
      return 'handled-ok';
    });

    const outcome = await store.processOnce(
      {
        consumerName: 'notification-consumer',
        messageId: 'msg-1',
        eventType: 'payment.completed',
      },
      work,
    );

    expect(outcome).toEqual({ status: 'processed', result: 'handled-ok' });
    expect(mock.transaction).toHaveBeenCalledTimes(1);
    expect(mock.insert).toHaveBeenCalledWith(processedMessages);
    expect(mock.values).toHaveBeenCalledWith({
      consumerName: 'notification-consumer',
      messageId: 'msg-1',
      eventType: 'payment.completed',
    });
    expect(mock.onConflictDoNothing).toHaveBeenCalledWith({
      target: [processedMessages.consumerName, processedMessages.messageId],
    });
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('skips work and returns duplicate when (consumerName, messageId) already exists', async () => {
    const mock = createMockDb([]);
    const store = new DrizzleProcessedMessageStore(mock.db);
    const work = vi.fn().mockResolvedValue('should-not-run');

    const outcome = await store.processOnce(
      {
        consumerName: 'notification-consumer',
        messageId: 'msg-dup',
        eventType: 'payment.completed',
      },
      work,
    );

    expect(outcome).toEqual({ status: 'duplicate' });
    expect(work).not.toHaveBeenCalled();
  });

  it('propagates errors from work so the transaction rolls back', async () => {
    const mock = createMockDb([{ id: 'pm-2' }]);
    const store = new DrizzleProcessedMessageStore(mock.db);
    const boom = new Error('transient db write failure');

    await expect(
      store.processOnce(
        {
          consumerName: 'requery-consumer',
          messageId: 'msg-err',
          eventType: 'payment.requery',
        },
        async () => {
          throw boom;
        },
      ),
    ).rejects.toThrow(boom);
  });
});
