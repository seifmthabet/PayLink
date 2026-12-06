import type { Envelope, EventPublisher, PaymentCompleted } from '@repo/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MessagingHealth } from '../../../messaging/index.js';
import type {
  OutboxRecord,
  OutboxRelayOptions,
  OutboxRelayStore,
} from '../application/outbox.port.js';
import { OutboxRelay } from './outbox-relay.worker.js';

function createEnvelope(id: string): Envelope<PaymentCompleted> {
  return {
    messageId: id,
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-06T18:00:00.000Z',
    payload: {
      paymentId: `pay-${id}`,
      reference: `REF-${id}`,
      customerId: 'cust-1',
      total: '50.00',
    },
  };
}

function createRelay(overrides: {
  claimBatch?: ReturnType<typeof vi.fn<OutboxRelayStore['claimBatch']>>;
  markPublished?: ReturnType<typeof vi.fn<OutboxRelayStore['markPublished']>>;
  markFailed?: ReturnType<typeof vi.fn<OutboxRelayStore['markFailed']>>;
  publish?: ReturnType<typeof vi.fn<EventPublisher['publish']>>;
  messagingHealth?: Partial<MessagingHealth>;
  options?: Partial<OutboxRelayOptions>;
}) {
  const claimBatch =
    overrides.claimBatch ??
    vi.fn<OutboxRelayStore['claimBatch']>().mockResolvedValue([]);
  const markPublished =
    overrides.markPublished ??
    vi.fn<OutboxRelayStore['markPublished']>().mockResolvedValue(undefined);
  const markFailed =
    overrides.markFailed ??
    vi.fn<OutboxRelayStore['markFailed']>().mockResolvedValue(undefined);
  const publish =
    overrides.publish ??
    vi.fn<EventPublisher['publish']>().mockResolvedValue(undefined);

  const store: OutboxRelayStore = {
    claimBatch,
    markPublished,
    markFailed,
  };
  const publisher: EventPublisher = {
    publish,
  };
  const messagingHealth: MessagingHealth = {
    isEnabled: vi.fn().mockReturnValue(true),
    checkHealth: vi.fn().mockResolvedValue('up'),
    ...overrides.messagingHealth,
  };
  const options: OutboxRelayOptions = {
    batchSize: 10,
    pollIntervalMs: 50,
    leaseMs: 30_000,
    baseRetryDelayMs: 1000,
    maxRetryDelayMs: 8000,
    ...overrides.options,
  };

  return {
    relay: new OutboxRelay(store, publisher, messagingHealth, options),
    claimBatch,
    markPublished,
    markFailed,
    publish,
    messagingHealth,
    options,
  };
}

describe('OutboxRelay', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('skips starting the polling timer when messaging is disabled', async () => {
    vi.useFakeTimers();
    const { relay, claimBatch } = createRelay({
      messagingHealth: { isEnabled: () => false },
    });

    relay.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(500);
    await relay.onApplicationShutdown();

    expect(claimBatch).not.toHaveBeenCalled();
  });

  it('claims, publishes, and marks rows published in order', async () => {
    const records: OutboxRecord[] = [
      { id: 'row-1', attempts: 1, envelope: createEnvelope('msg-1') },
      { id: 'row-2', attempts: 1, envelope: createEnvelope('msg-2') },
    ];
    const { relay, claimBatch, markPublished, markFailed, publish } =
      createRelay({
        claimBatch: vi
          .fn<OutboxRelayStore['claimBatch']>()
          .mockResolvedValue(records),
      });

    const count = await relay.runOnce();

    expect(count).toBe(2);
    expect(claimBatch).toHaveBeenCalledWith(10, 30_000);
    expect(publish).toHaveBeenNthCalledWith(1, records[0].envelope);
    expect(publish).toHaveBeenNthCalledWith(2, records[1].envelope);
    expect(markPublished).toHaveBeenNthCalledWith(1, 'row-1');
    expect(markPublished).toHaveBeenNthCalledWith(2, 'row-2');
    expect(markFailed).not.toHaveBeenCalled();
  });

  it('records failure with exponential backoff capped at maxRetryDelayMs and continues batch', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);

    const failingRecord: OutboxRecord = {
      id: 'row-fail',
      attempts: 5,
      envelope: createEnvelope('msg-fail'),
    };
    const okRecord: OutboxRecord = {
      id: 'row-ok',
      attempts: 1,
      envelope: createEnvelope('msg-ok'),
    };
    const publishMock = vi
      .fn<EventPublisher['publish']>()
      .mockRejectedValueOnce(new Error('broker offline'))
      .mockResolvedValueOnce(undefined);

    const { relay, markFailed, markPublished } = createRelay({
      claimBatch: vi
        .fn<OutboxRelayStore['claimBatch']>()
        .mockResolvedValue([failingRecord, okRecord]),
      publish: publishMock,
      options: {
        baseRetryDelayMs: 1000,
        maxRetryDelayMs: 8000,
      },
    });

    const count = await relay.runOnce();

    expect(count).toBe(2);
    expect(markFailed).toHaveBeenCalledWith(
      'row-fail',
      'broker offline',
      // attempt 5 -> 1000 * 2^4 = 16000, capped at maxRetryDelayMs = 8000
      new Date(1_008_000),
    );
    expect(markPublished).toHaveBeenCalledWith('row-ok');
  });

  it('prevents overlapping ticks and waits for in-flight sweep on shutdown', async () => {
    let releaseClaim!: () => void;
    const claimGate = new Promise<OutboxRecord[]>((resolve) => {
      releaseClaim = () => resolve([]);
    });
    const claimBatch = vi
      .fn<OutboxRelayStore['claimBatch']>()
      .mockReturnValue(claimGate);

    const { relay } = createRelay({ claimBatch });

    const firstTick = relay.tick();
    const secondTick = relay.tick();
    await secondTick;

    expect(claimBatch).toHaveBeenCalledTimes(1);

    let shutdownResolved = false;
    const shutdownPromise = relay.onApplicationShutdown().then(() => {
      shutdownResolved = true;
    });

    await Promise.resolve();
    expect(shutdownResolved).toBe(false);

    releaseClaim();
    await Promise.all([firstTick, shutdownPromise]);
    expect(shutdownResolved).toBe(true);
  });
});
