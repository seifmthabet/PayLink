import type { PaymentStatus } from '@repo/contracts';
import type { Clock, Money } from '@repo/shared-kernel';

import type { PaymentHistoryEntry } from './payment-history-entry.js';
import { isFinalStatus } from './payment-status.js';
import { PAYMENT_TRANSITIONS } from './payment-transition-table.js';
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
 * Payment aggregate.
 *
 * State changes go exclusively through {@link apply}, which consults the
 * transition table. Every successful transition writes one history entry;
 * refused transitions leave state, version, timestamps, and history untouched.
 */
export class Payment {
  #status: PaymentStatus;
  #version: number;
  readonly #history: PaymentHistoryEntry[];
  readonly #clock: Clock;

  readonly id: string;
  readonly reference: string;
  readonly amount: Money;
  readonly fee: Money;
  readonly total: Money;
  readonly createdAt: Date;
  updatedAt: Date;

  private constructor(
    props: PaymentProps,
    status: PaymentStatus,
    version: number,
    createdAt: Date,
    updatedAt: Date,
    history: readonly PaymentHistoryEntry[],
    clock: Clock,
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
    this.#clock = clock;
  }

  static create(props: PaymentProps, clock: Clock): Payment {
    const now = clock.now();
    return new Payment(
      props,
      'INITIATED',
      0,
      new Date(now),
      new Date(now),
      [],
      clock,
    );
  }

  static rehydrate(snapshot: PaymentSnapshot, clock: Clock): Payment {
    return new Payment(
      snapshot,
      snapshot.status,
      snapshot.version,
      new Date(snapshot.createdAt),
      new Date(snapshot.updatedAt),
      snapshot.history,
      clock,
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
    options: { note?: string } = {},
  ): PaymentTransitionResult {
    const fromStatus = this.#status;
    const toStatus = PAYMENT_TRANSITIONS[fromStatus][trigger];

    if (!toStatus) {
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

    const occurredAt = this.#clock.now();
    const historyEntry: PaymentHistoryEntry = Object.freeze({
      paymentId: this.id,
      fromStatus,
      toStatus,
      trigger,
      ...(options.note === undefined ? {} : { note: options.note }),
      occurredAt: new Date(occurredAt),
    });

    this.#status = toStatus;
    this.#version += 1;
    this.updatedAt = new Date(occurredAt);
    this.#history.push(historyEntry);

    return {
      applied: true,
      fromStatus,
      toStatus,
      trigger,
      historyEntry,
    };
  }
}
