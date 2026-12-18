import type { Clock } from '@repo/shared-kernel';

import { ConflictDomainError } from '../../../common/errors/domain.error.js';
import type {
  IdempotencyRecord,
  IdempotencyStore,
  StoredResponse,
} from './idempotency-store.port.js';
import type { Sleeper } from './sleeper.port.js';

export interface IdempotencyServiceOptions {
  /** How long a claimed key stays owned before another caller may reclaim it. */
  readonly leaseMs?: number;
  /** How long a duplicate request waits for the in-progress owner. */
  readonly waitMs?: number;
  /** Poll interval while waiting for the in-progress owner. */
  readonly pollMs?: number;
  /** How long a completed key is kept before cleanup. */
  readonly ttlMs?: number;
}

const DEFAULT_OPTIONS: Required<IdempotencyServiceOptions> = {
  leaseMs: 30_000,
  waitMs: 5_000,
  pollMs: 50,
  ttlMs: 24 * 60 * 60 * 1000,
};

export interface RunIdempotentInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly handler: () => Promise<StoredResponse>;
}

export interface IdempotentRunResult {
  readonly response: StoredResponse;
  /** True when the response came from a stored or in-progress owner, not this call. */
  readonly replayed: boolean;
}

/**
 * Coordinates idempotent request execution.
 *
 * The first caller for `(userId, key)` runs the handler and stores its
 * response. Duplicates with the same request hash replay that response;
 * duplicates with a different hash are rejected with a conflict. The
 * uniqueness guarantee comes from the store's atomic `claim`, not from a
 * read-then-write check.
 */
export class IdempotencyService {
  private readonly options: Required<IdempotencyServiceOptions>;

  constructor(
    private readonly store: IdempotencyStore,
    private readonly clock: Clock,
    private readonly sleeper: Sleeper,
    options: IdempotencyServiceOptions = {},
  ) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  async run(input: RunIdempotentInput): Promise<StoredResponse> {
    const result = await this.runTracked(input);
    return result.response;
  }

  /**
   * Same semantics as `run`, plus whether the response was replayed from an
   * earlier or in-progress execution (used by transports to mark replays).
   */
  async runTracked(input: RunIdempotentInput): Promise<IdempotentRunResult> {
    const now = this.clock.now();
    const claim = await this.store.claim({
      userId: input.userId,
      key: input.key,
      requestHash: input.requestHash,
      lockedUntil: new Date(now.getTime() + this.options.leaseMs),
      expiresAt: new Date(now.getTime() + this.options.ttlMs),
      now,
    });

    if (claim.acquired) {
      return { response: await this.execute(input), replayed: false };
    }

    const existing = claim.record;
    this.assertSameRequest(existing, input.requestHash);

    if (existing.state === 'COMPLETED') {
      return { response: this.requireStoredResponse(existing), replayed: true };
    }

    // A payment that already exists has published a provisional processing
    // response in the creation transaction. Never reclaim or rerun it: return
    // that response while the original request converges the outcome.
    if (existing.response !== null) {
      return { response: existing.response, replayed: true };
    }

    if (this.isLeaseExpired(existing, now) && (await this.reclaim(input))) {
      return { response: await this.execute(input), replayed: false };
    }

    const deadline = now.getTime() + this.options.waitMs;
    while (this.clock.now().getTime() < deadline) {
      await this.sleeper.wait(this.options.pollMs);

      const record = await this.store.find(input.userId, input.key);
      if (!record) {
        // The owner released the key (for example after a failure); try again.
        return this.runTracked(input);
      }

      this.assertSameRequest(record, input.requestHash);

      if (record.state === 'COMPLETED') {
        return { response: this.requireStoredResponse(record), replayed: true };
      }

      if (record.response !== null) {
        return { response: record.response, replayed: true };
      }

      if (
        this.isLeaseExpired(record, this.clock.now()) &&
        (await this.reclaim(input))
      ) {
        return { response: await this.execute(input), replayed: false };
      }
    }

    throw new ConflictDomainError(
      'A request with this idempotency key is still in progress.',
      'IDEMPOTENCY_IN_PROGRESS',
      { userId: input.userId, key: input.key },
    );
  }

  private async execute(input: RunIdempotentInput): Promise<StoredResponse> {
    let response: StoredResponse;

    try {
      response = await input.handler();
    } catch (error) {
      const record = await this.store.find(input.userId, input.key);
      const hasPendingPayment =
        record !== null &&
        record.requestHash === input.requestHash &&
        record.state === 'IN_PROGRESS' &&
        record.response !== null;

      if (!hasPendingPayment) {
        await this.store.release({
          userId: input.userId,
          key: input.key,
          requestHash: input.requestHash,
        });
      }
      throw error;
    }

    const completed = await this.store.complete({
      userId: input.userId,
      key: input.key,
      requestHash: input.requestHash,
      response,
      now: this.clock.now(),
    });

    if (completed) {
      return response;
    }

    // The lease was reclaimed while the handler ran. Prefer the response the
    // new owner stored; otherwise the key is still in progress.
    const record = await this.store.find(input.userId, input.key);
    if (
      record &&
      record.requestHash === input.requestHash &&
      record.state === 'COMPLETED'
    ) {
      return this.requireStoredResponse(record);
    }

    throw new ConflictDomainError(
      'A request with this idempotency key is still in progress.',
      'IDEMPOTENCY_IN_PROGRESS',
      { userId: input.userId, key: input.key },
    );
  }

  private reclaim(input: RunIdempotentInput): Promise<boolean> {
    const now = this.clock.now();
    return this.store.reclaim({
      userId: input.userId,
      key: input.key,
      requestHash: input.requestHash,
      lockedUntil: new Date(now.getTime() + this.options.leaseMs),
      now,
    });
  }

  private isLeaseExpired(record: IdempotencyRecord, now: Date): boolean {
    return (
      record.lockedUntil === null ||
      record.lockedUntil.getTime() <= now.getTime()
    );
  }

  private assertSameRequest(
    record: IdempotencyRecord,
    requestHash: string,
  ): void {
    if (record.requestHash !== requestHash) {
      throw new ConflictDomainError(
        'The idempotency key was reused with a different request.',
        'IDEMPOTENCY_KEY_REUSED',
        { userId: record.userId, key: record.key },
      );
    }
  }

  private requireStoredResponse(record: IdempotencyRecord): StoredResponse {
    if (!record.response) {
      throw new Error(
        `Idempotency record for key "${record.key}" is completed without a stored response.`,
      );
    }

    return record.response;
  }
}
