import type { PaymentFailureCode, PaymentStatus } from '@repo/contracts';

import type { BillerIdentityView } from '../../biller-catalog/index.js';
import type { PaymentEventPublicationView } from '../../outbox/index.js';
import type { PaymentLedgerEntryView } from '../../wallets/index.js';
import type {
  NotificationView,
  PaymentAccessScope,
  PaymentDetailView,
  PaymentHistoryView,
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
  readonly ledgerEntries: readonly PaymentLedgerEntryResponse[];
  readonly eventPublications: readonly PaymentEventPublicationResponse[];
  readonly notifications: readonly NotificationView[];
}

/**
 * Applies the per-role visibility matrix.
 *
 * - customer: no `customerId` (it is their own), no `commission`, no
 *   `agentWalletId`, wallet-owning columns of ledger rows removed;
 * - agent: adds `commission` and `agentWalletId` (their money and wallet);
 * - support: everything, including the last outbox publish error.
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
    ...(isAgent || isSupport
      ? { agentWalletId: payment.agentWalletId }
      : {}),
    billAccountRef: payment.billAccountRef,
    billerReference: payment.billerReference,
    biller: payment.biller,
    service: payment.service,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
    history: payment.history,
    ledgerEntries: payment.ledgerEntries.map((entry) =>
      isSupport
        ? entry
        : {
            id: entry.id,
            reference: entry.reference,
            walletId: entry.walletId,
            walletType: entry.walletType,
            entryType: entry.entryType,
            bucket: entry.bucket,
            amount: entry.amount,
            direction: entry.direction,
            currency: entry.currency,
            description: entry.description,
            createdAt: entry.createdAt,
          },
    ),
    eventPublications: payment.eventPublications.map((event) => ({
      ...event,
      lastPublishError: isSupport ? event.lastPublishError : null,
    })),
    notifications: payment.notifications,
  };
}
