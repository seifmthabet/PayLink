/**
 * Injection token for the idempotency persistence port.
 */
export const IDEMPOTENCY_STORE = Symbol('IDEMPOTENCY_STORE');

export type IdempotencyState = 'IN_PROGRESS' | 'COMPLETED';

/**
 * The transport-agnostic response that is stored for a key and replayed on
 * duplicate requests.
 */
export interface StoredResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface IdempotencyRecord {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly state: IdempotencyState;
  readonly response: StoredResponse | null;
  readonly lockedUntil: Date | null;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export type ClaimResult =
  | { readonly acquired: true }
  | { readonly acquired: false; readonly record: IdempotencyRecord };

export interface ClaimInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly lockedUntil: Date;
  readonly expiresAt: Date;
  readonly now: Date;
}

export interface CompleteInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly response: StoredResponse;
  readonly now: Date;
}

export interface ReleaseInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
}

export interface ReclaimInput {
  readonly userId: string;
  readonly key: string;
  readonly requestHash: string;
  readonly lockedUntil: Date;
  readonly now: Date;
}

/**
 * Persistence port for idempotency keys.
 *
 * `claim` must be atomic: two concurrent callers for the same
 * `(userId, key)` may never both receive `acquired: true`. `reclaim` must
 * refuse records that already carry a response, because a provisional
 * response commits with a payment and must never be rerun.
 */
export interface IdempotencyStore {
  claim(input: ClaimInput): Promise<ClaimResult>;
  find(userId: string, key: string): Promise<IdempotencyRecord | null>;
  complete(input: CompleteInput): Promise<boolean>;
  release(input: ReleaseInput): Promise<void>;
  reclaim(input: ReclaimInput): Promise<boolean>;
  deleteExpired(now: Date): Promise<number>;
}
