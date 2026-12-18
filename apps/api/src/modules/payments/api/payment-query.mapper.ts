import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';

import type { BillerIdentityView } from '../../biller-catalog/index.js';
import type { PaymentEventPublicationView } from '../../outbox/index.js';
import type { PaymentLedgerEntryView } from '../../wallets/index.js';
import type {
  NotificationView,
  PaymentAccessScope,
  PaymentDetailView,
  PaymentHistoryView,
  PaymentListItemView,
  PaymentListPage,
  PaymentServiceView,
} from '../application/payment-query.port.js';

/**
 * The HTTP contract for `GET /v1/payments/{reference}` and the support
 * variant. It is defined apart from the application view so the visibility
 * matrix lives in exactly one place: this mapper.
 */
export type PaymentHistoryResponse = PaymentHistoryView;

export interface PaymentLedgerEntryResponse extends Omit<
  PaymentLedgerEntryView,
  'accountId' | 'systemKey'
> {
  readonly accountId?: string | null;
  readonly systemKey?: string | null;
}

export interface PaymentEventPublicationResponse extends Omit<
  PaymentEventPublicationView,
  'lastPublishError'
> {
  readonly lastPublishError: string | null;
}

export interface PaymentDetailResponse {
  readonly id: string;
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly initiatedBy: 'customer' | 'agent';
  readonly amount: string;
  readonly fee: string;
  readonly commission?: string;
  readonly total: string;
  readonly currency: string | null;
  readonly failureReason: string | null;
  readonly failureCode: PaymentFailureCode | null;
  readonly customerId?: string;
  readonly agentId: string | null;
  readonly agentWalletId?: string | null;
  readonly billAccountRef: string | null;
  readonly billerReference: string | null;
  readonly biller: BillerIdentityView | null;
  readonly service: PaymentServiceView | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly history: readonly PaymentHistoryResponse[];
  /** Support-only internal data; omitted from owner responses. */
  readonly ledgerEntries?: readonly PaymentLedgerEntryResponse[];
  /** Support-only internal data; omitted from owner responses. */
  readonly eventPublications?: readonly PaymentEventPublicationResponse[];
  readonly notifications: readonly NotificationView[];
}

/**
 * Applies the per-role visibility matrix.
 *
 * - customer: no `customerId` (it is their own), no `commission`, no
 *   internal ledger/outbox/wallet details;
 * - agent: adds `commission`, still no customer id or internal details;
 * - support: everything, including ledger entries, outbox publications and
 *   the last outbox publish error.
 */
export function toPaymentDetail(
  payment: PaymentDetailView,
  scope: PaymentAccessScope,
): PaymentDetailResponse {
  const isSupport = scope.role === 'support';
  const isAgent = scope.role === 'agent';

  return {
    id: payment.id,
    reference: payment.reference,
    status: payment.status,
    initiatedBy: payment.agentId === null ? 'customer' : 'agent',
    amount: payment.amount,
    fee: payment.fee,
    ...(isAgent || isSupport ? { commission: payment.commission } : {}),
    total: payment.total,
    currency: payment.currency,
    failureReason: payment.failureReason,
    failureCode: payment.failureCode,
    ...(isSupport ? { customerId: payment.customerId } : {}),
    agentId: payment.agentId,
    ...(isSupport ? { agentWalletId: payment.agentWalletId } : {}),
    billAccountRef: payment.billAccountRef,
    billerReference: payment.billerReference,
    biller: payment.biller,
    service: payment.service,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    history: payment.history,
    ...(isSupport
      ? {
          ledgerEntries: payment.ledgerEntries,
          eventPublications: payment.eventPublications,
        }
      : {}),
    notifications: payment.notifications,
  };
}


/**
 * Owner-facing payment list item. It mirrors the fields the client needs for
 * the list screen while keeping internal data out: no customer id, wallet ids,
 * ledger entries or outbox rows. Commission is shown only to agents.
 */
export interface PaymentListItemResponse {
  readonly id: string;
  readonly reference: string;
  readonly status: PaymentStatus;
  readonly initiatedBy: 'customer' | 'agent';
  readonly billerCode: string | null;
  readonly serviceCode: string | null;
  readonly amount: string;
  readonly fee: string;
  readonly commission?: string;
  readonly total: string;
  readonly currency: string | null;
  readonly failureReason: string | null;
  readonly failureCode: PaymentFailureCode | null;
  readonly agentId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PaymentListPageResponse {
  readonly data: readonly PaymentListItemResponse[];
  readonly pagination: {
    readonly page: number;
    readonly limit: number;
    readonly totalItems: number;
    readonly totalPages: number;
  };
}

export function toPaymentListItem(
  item: PaymentListItemView,
  scope: PaymentAccessScope,
): PaymentListItemResponse {
  const showCommission = scope.role !== 'customer';

  return {
    id: item.id,
    reference: item.reference,
    status: item.status,
    initiatedBy: item.agentId === null ? 'customer' : 'agent',
    billerCode: item.billerCode,
    serviceCode: item.serviceCode,
    amount: item.amount,
    fee: item.fee,
    ...(showCommission ? { commission: item.commission } : {}),
    total: item.total,
    currency: item.currency,
    failureReason: item.failureReason,
    failureCode: item.failureCode,
    agentId: item.agentId,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function toPaymentListPage(
  page: PaymentListPage,
  scope: PaymentAccessScope,
): PaymentListPageResponse {
  return {
    data: page.items.map((item) => toPaymentListItem(item, scope)),
    pagination: {
      page: page.page,
      limit: page.limit,
      totalItems: page.totalItems,
      totalPages: page.totalPages,
    },
  };
}
