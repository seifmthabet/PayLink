import type { PaymentStatus } from '@repo/contracts';
import type { Clock, Money } from '@repo/shared-kernel';

import type { PaymentHistoryEntry } from './payment-history-entry.js';
import { isFinalStatus } from './payment-status.js';
import type { PaymentTrigger } from './payment-trigger.js';

export interface PaymentProps {
  readonly id: string;
  readonly reference: string;
  readonly amount: Money;
  readonly fee: Money;
  readonly total: Money;
}

export interface PaymentSnapshot extends PaymentProps {
  readonly status: PaymentStatus;
  readonly version: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly history: readonly PaymentHistoryEntry[];
}

export type PaymentTransitionResult =
  | {
      readonly applied: true;
      readonly fromStatus: PaymentStatus;
      readonly toStatus: PaymentStatus;
      readonly trigger: PaymentTrigger;
      readonly historyEntry: PaymentHistoryEntry;
    }
  | {
      readonly applied: false;
      readonly fromStatus: PaymentStatus;
      readonly toStatus: PaymentStatus;
      readonly trigger: PaymentTrigger;
      readonly reason: 'FINAL_STATE' | 'ILLEGAL_TRANSITION';
    };

/**
 * Red-phase aggregate skeleton. The transition behavior is intentionally
 * missing so the lifecycle tests fail until the green commit.
 */
export class Payment {
  readonly #status: PaymentStatus;
  readonly #version: number;
  readonly #history: PaymentHistoryEntry[];

  readonly id: string;
  readonly reference: string;
  readonly amount: Money;
  readonly fee: Money;
  readonly total: Money;
  readonly createdAt: Date;
  readonly updatedAt: Date;

  private constructor(
    props: PaymentProps,
    status: PaymentStatus,
    version: number,
    createdAt: Date,
    updatedAt: Date,
    history: readonly PaymentHistoryEntry[],
  ) {
    this.id = props.id;
    this.reference = props.reference;
    this.amount = props.amount;
    this.fee = props.fee;
    this.total = props.total;
    this.#status = status;
    this.#version = version;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
    this.#history = [...history];
  }

  static create(props: PaymentProps, clock: Clock): Payment {
    const now = clock.now();
    return new Payment(props, 'INITIATED', 0, new Date(now), new Date(now), []);
  }

  static rehydrate(snapshot: PaymentSnapshot, _clock: Clock): Payment {
    return new Payment(
      snapshot,
      snapshot.status,
      snapshot.version,
      new Date(snapshot.createdAt),
      new Date(snapshot.updatedAt),
      snapshot.history,
    );
  }

  get status(): PaymentStatus {
    return this.#status;
  }

  get version(): number {
    return this.#version;
  }

  get history(): readonly PaymentHistoryEntry[] {
    return [...this.#history];
  }

  apply(
    trigger: PaymentTrigger,
    _options: { note?: string } = {},
  ): PaymentTransitionResult {
    const fromStatus = this.#status;

    return {
      applied: false,
      fromStatus,
      toStatus: fromStatus,
      trigger,
      reason: isFinalStatus(fromStatus)
        ? 'FINAL_STATE'
        : 'ILLEGAL_TRANSITION',
    };
  }
}
