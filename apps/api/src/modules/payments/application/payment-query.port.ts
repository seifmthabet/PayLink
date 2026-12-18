import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';

import type { BillerIdentityView } from '../../biller-catalog/index.js';
import type {
  NotificationChannel,
  NotificationStatus,
} from '../../notifications/index.js';
import type { PaymentEventPublicationView } from '../../outbox/index.js';
import type { PaymentLedgerEntryView } from '../../wallets/index.js';

export const PAYMENT_QUERY_PORT = Symbol('PAYMENT_QUERY_PORT');

/**
 * Who is asking for a payment. The scope is part of the query, never a
 * post-fetch check, so an out-of-scope payment cannot be loaded by accident.
 *
 * - `customer`: only payments whose `customer_id` is the account id;
 * - `agent`: only payments whose `agent_id` is the agent id;
 * - `support`: any payment (the documented cross-customer lookup role).
 */
export type PaymentAccessScope =
  | { readonly role: 'customer'; readonly accountId: string }
  | { readonly role: 'agent'; readonly agentId: string }
  | { readonly role: 'support' };

export type { NotificationChannel, NotificationStatus };

/**
 * A customer-facing notification record. No notification consumer persists
 * delivery outcomes yet, so the lookup returns an empty list; the shape is
 * defined here so the contract cannot drift into an untyped `unknown[]`.
 */
export interface NotificationView {
  readonly id: string;
  readonly type: NotificationChannel;
  readonly title: string;
  readonly message: string;
  readonly status: NotificationStatus;
  readonly createdAt: Date;
}

/**
 * One lifecycle entry. `persisted: false` marks the synthetic `INITIATED`
 * origin: the first stored history row is written by the first transition, so
 * the payment's creation timestamp stands in for it.
 */
export interface PaymentHistoryView {
  readonly id: string | null;
  readonly fromStatus: PaymentStatus | null;
  readonly toStatus: PaymentStatus;
  readonly event: string;
  readonly occurredAt: Date;
  readonly note: string | null;
  readonly actorId: string | null;
  readonly metadata: Record<string, unknown>;
  readonly persisted: boolean;
}

export interface PaymentCoreView {
  readonly id: string;
  readonly reference: string;
  readonly customerId: string;
  readonly billerId: string;
  readonly agentId: string | null;
  readonly agentWalletId: string | null;
  readonly billAccountRef: string | null;
  readonly billerReference: string | null;
  readonly amount: string;
  readonly fee: string;
  readonly commission: string;
  readonly total: string;
  readonly status: PaymentStatus;
  readonly failureReason: string | null;
  readonly failureCode: PaymentFailureCode | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly history: readonly PaymentHistoryView[];
}

export interface PaymentServiceView {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface PaymentDetailView extends PaymentCoreView {
  /**
   * Currency is not stored on the payment row; it is derived from the
   * payment's ledger entries and is `null` while the payment has none.
   */
  readonly currency: string | null;
  readonly biller: BillerIdentityView | null;
  /**
   * Payments persist a biller id, not a service id, so a historical service
   * cannot be resolved reliably. The field exists so the contract is stable
   * for the payment-creation work that will add `service_id`.
   */
  readonly service: PaymentServiceView | null;
  readonly ledgerEntries: readonly PaymentLedgerEntryView[];
  readonly eventPublications: readonly PaymentEventPublicationView[];
  readonly notifications: readonly NotificationView[];
}

export interface PaymentListQuery {
  readonly page: number;
  readonly limit: number;
  readonly status?: PaymentStatus;
}

export interface PaymentListItemView {
  readonly id: string;
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly agentId: string | null;
  readonly amount: string;
  readonly fee: string;
  readonly commission: string;
  readonly total: string;
  readonly currency: string | null;
  readonly failureReason: string | null;
  readonly failureCode: PaymentFailureCode | null;
  readonly billerCode: string | null;
  readonly serviceCode: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PaymentListPage {
  readonly items: readonly PaymentListItemView[];
  readonly page: number;
  readonly limit: number;
  readonly totalItems: number;
  readonly totalPages: number;
}

export interface PaymentQueryPort {
  findByReference(
    reference: string,
    scope: PaymentAccessScope,
  ): Promise<PaymentCoreView | null>;
  list(
    query: PaymentListQuery,
    scope: PaymentAccessScope,
  ): Promise<PaymentListPage>;
}

export const RECONCILIATION_PAYMENT_PORT = Symbol(
  'RECONCILIATION_PAYMENT_PORT',
);

export interface ReconciliationPaymentView {
  readonly reference: string;
  readonly amount: string;
  readonly status: 'COMPLETED' | 'FAILED' | 'REJECTED' | 'REFUNDED';
}

export interface ReconciliationPaymentPort {
  listForBillerDate(
    billerId: string,
    businessDate: string,
    timeZone?: string,
  ): Promise<ReconciliationPaymentView[]>;
}
