import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';
import type { Clock, Money } from '@repo/shared-kernel';

import type { PaymentHistoryEntry } from './payment-history-entry.js';
import { isFinalStatus } from './payment-status.js';
import { PAYMENT_TRANSITIONS } from './payment-transition-table.js';
import type { PaymentTrigger } from './payment-trigger.js';

export interface PaymentProps {
  readonly id: string;
  readonly reference: string;
  readonly customerId: string;
  readonly payingAccountId?: string;
  readonly payingWalletId?: string;
  readonly billerId: string;
  readonly serviceId?: string;
  readonly amount: Money;
  readonly fee: Money;
  readonly commission: Money;
  readonly total: Money;
  readonly agentId?: string;
  readonly agentWalletId?: string;
  readonly billAccountRef?: string;
  readonly billerReference?: string;
}

export interface PaymentSnapshot extends PaymentProps {
  readonly status: PaymentStatus;
  readonly version: number;
  readonly failureReason: string | null;
  readonly failureCode: PaymentFailureCode | null;
  readonly billerFailureCode: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly history: readonly PaymentHistoryEntry[];
}

export interface PaymentApplyOptions {
  readonly note?: string;
  readonly failureReason?: string;
  readonly failureCode?: PaymentFailureCode;
  readonly billerFailureCode?: string;
  readonly billerReference?: string;
  /** Authenticated actor or system component that triggered the transition. */
  readonly actorId?: string;
  /** Small allowlisted transition context; never a raw biller payload. */
  readonly metadata?: Readonly<Record<string, unknown>>;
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
  #failureReason: string | null;
  #failureCode: PaymentFailureCode | null;
  #billerFailureCode: string | null;
  #billerReference: string | undefined;
  readonly #history: PaymentHistoryEntry[];
  readonly #clock: Clock;

  readonly id: string;
  readonly reference: string;
  readonly customerId: string;
  readonly payingAccountId: string;
  readonly payingWalletId: string | undefined;
  readonly billerId: string;
  readonly serviceId: string | undefined;
  readonly amount: Money;
  readonly fee: Money;
  readonly commission: Money;
  readonly total: Money;
  readonly agentId: string | undefined;
  readonly agentWalletId: string | undefined;
  readonly billAccountRef: string | undefined;
  readonly createdAt: Date;
  updatedAt: Date;

  private constructor(
    props: PaymentProps,
    status: PaymentStatus,
    version: number,
    failureReason: string | null,
    failureCode: PaymentFailureCode | null,
    billerFailureCode: string | null,
    createdAt: Date,
    updatedAt: Date,
    history: readonly PaymentHistoryEntry[],
    clock: Clock,
  ) {
    this.id = props.id;
    this.reference = props.reference;
    this.customerId = props.customerId;
    this.payingAccountId =
      props.payingAccountId === undefined
        ? props.customerId
        : (normalizeOptionalText(props.payingAccountId) ?? props.customerId);
    this.payingWalletId =
      props.payingWalletId === undefined
        ? undefined
        : normalizeOptionalText(props.payingWalletId);
    this.billerId = props.billerId;
    this.serviceId =
      props.serviceId === undefined
        ? undefined
        : normalizeOptionalText(props.serviceId);
    this.amount = props.amount;
    this.fee = props.fee;
    this.commission = props.commission;
    this.total = props.total;
    this.agentId = props.agentId;
    this.agentWalletId = props.agentWalletId;
    this.billAccountRef = props.billAccountRef;
    this.#billerReference = props.billerReference;
    this.#status = status;
    this.#version = version;
    this.#failureReason = failureReason;
    this.#failureCode = failureCode;
    this.#billerFailureCode = billerFailureCode;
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
      null,
      null,
      null,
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
      snapshot.failureReason,
      snapshot.failureCode ?? null,
      snapshot.billerFailureCode ?? null,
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

  get failureReason(): string | null {
    return this.#failureReason;
  }

  get failureCode(): PaymentFailureCode | null {
    return this.#failureCode;
  }

  get billerFailureCode(): string | null {
    return this.#billerFailureCode;
  }

  get billerReference(): string | undefined {
    return this.#billerReference;
  }

  get history(): readonly PaymentHistoryEntry[] {
    return [...this.#history];
  }

  toSnapshot(): PaymentSnapshot {
    return {
      id: this.id,
      reference: this.reference,
      customerId: this.customerId,
      payingAccountId: this.payingAccountId,
      ...(this.payingWalletId === undefined
        ? {}
        : { payingWalletId: this.payingWalletId }),
      billerId: this.billerId,
      ...(this.serviceId === undefined ? {} : { serviceId: this.serviceId }),
      amount: this.amount,
      fee: this.fee,
      commission: this.commission,
      total: this.total,
      ...(this.agentId === undefined ? {} : { agentId: this.agentId }),
      ...(this.agentWalletId === undefined
        ? {}
        : { agentWalletId: this.agentWalletId }),
      ...(this.billAccountRef === undefined
        ? {}
        : { billAccountRef: this.billAccountRef }),
      ...(this.#billerReference === undefined
        ? {}
        : { billerReference: this.#billerReference }),
      status: this.#status,
      version: this.#version,
      failureReason: this.#failureReason,
      failureCode: this.#failureCode,
      billerFailureCode: this.#billerFailureCode,
      createdAt: new Date(this.createdAt),
      updatedAt: new Date(this.updatedAt),
      history: this.history,
    };
  }

  apply(
    trigger: PaymentTrigger,
    options: PaymentApplyOptions = {},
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
    this.#status = toStatus;
    this.#version += 1;
    const actorId =
      options.actorId === undefined
        ? undefined
        : normalizeOptionalText(options.actorId);
    const metadata =
      options.metadata === undefined
        ? undefined
        : Object.freeze({ ...options.metadata });
    const historyEntry: PaymentHistoryEntry = Object.freeze({
      paymentId: this.id,
      fromStatus,
      toStatus,
      trigger,
      ...(options.note === undefined ? {} : { note: options.note }),
      ...(actorId === undefined ? {} : { actorId }),
      ...(metadata === undefined ? {} : { metadata }),
      version: this.#version,
      occurredAt: new Date(occurredAt),
    });

    this.updatedAt = new Date(occurredAt);
    this.#history.push(historyEntry);
    this.recordOutcomeDetails(toStatus, options);

    return {
      applied: true,
      fromStatus,
      toStatus,
      trigger,
      historyEntry,
    };
  }

  private recordOutcomeDetails(
    toStatus: PaymentStatus,
    options: PaymentApplyOptions,
  ): void {
    if (toStatus === 'COMPLETED') {
      this.#failureReason = null;
      this.#failureCode = null;
      this.#billerFailureCode = null;
    } else {
      if (options.failureReason !== undefined) {
        this.#failureReason =
          normalizeOptionalText(options.failureReason) ?? null;
      }
      if (options.failureCode !== undefined) {
        this.#failureCode = options.failureCode;
      }
      if (options.billerFailureCode !== undefined) {
        this.#billerFailureCode =
          normalizeOptionalText(options.billerFailureCode) ?? null;
      }
    }

    if (options.billerReference !== undefined) {
      this.#billerReference = normalizeOptionalText(
        options.billerReference,
      );
    }
  }
}

function normalizeOptionalText(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
