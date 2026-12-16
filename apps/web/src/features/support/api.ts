import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type {
  PaymentPage,
  PaymentStatus,
  ReconciliationItem,
  ReconciliationItemPage,
  RefundRequest,
  RefundRequestPage,
  SupportPaymentDetail,
  User,
  UserPage,
} from '../../api/types'
import { clampLimit, clampPage } from '../../lib/pagination'

export type SupportUserStatus = NonNullable<User['status']>
export type SupportRefundStatus = NonNullable<RefundRequest['status']>
export type ReconciliationStatus = NonNullable<ReconciliationItem['status']>
export type ReconciliationUpdateStatus = 'reviewed' | 'resolved'

export interface SearchSupportUsersParams {
  q: string
  page: number
  limit: number
  status?: SupportUserStatus
}

export interface SearchSupportPaymentsParams {
  page: number
  limit: number
  customerId?: string
  status?: PaymentStatus
  from?: string
  to?: string
}

export function getSupportPayment(
  reference: string,
): Promise<SupportPaymentDetail> {
  return callApi<SupportPaymentDetail>(() =>
    apiClient.GET('/v1/support/payments/{reference}', {
      params: { path: { reference } },
    }),
  )
}

export function searchSupportUsers(
  params: SearchSupportUsersParams,
): Promise<UserPage> {
  return callApi<UserPage>(() =>
    apiClient.GET('/v1/support/users', {
      params: {
        query: {
          q: params.q,
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.status ? { status: params.status } : {}),
        },
      },
    }),
  )
}

export function searchSupportPayments(
  params: SearchSupportPaymentsParams,
): Promise<PaymentPage> {
  return callApi<PaymentPage>(() =>
    apiClient.GET('/v1/support/payments', {
      params: {
        query: {
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.customerId ? { customerId: params.customerId } : {}),
          ...(params.status ? { status: params.status } : {}),
          ...(params.from ? { from: params.from } : {}),
          ...(params.to ? { to: params.to } : {}),
        },
      },
    }),
  )
}

export function blockUser(userId: string, reason: string): Promise<User> {
  return callApi<User>(() =>
    apiClient.POST('/v1/support/users/{id}/block', {
      params: { path: { id: userId } },
      body: { reason },
    }),
  )
}

export function unblockUser(userId: string): Promise<User> {
  return callApi<User>(() =>
    apiClient.POST('/v1/support/users/{id}/unblock', {
      params: { path: { id: userId } },
    }),
  )
}

export function getSupportRefundRequests(params: {
  page: number
  limit: number
  status?: SupportRefundStatus
}): Promise<RefundRequestPage> {
  return callApi<RefundRequestPage>(() =>
    apiClient.GET('/v1/support/refund-requests', {
      params: {
        query: {
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.status ? { status: params.status } : {}),
        },
      },
    }),
  )
}

export function approveRefundRequest(id: string): Promise<RefundRequest> {
  return callApi<RefundRequest>(() =>
    apiClient.POST('/v1/support/refund-requests/{id}/approve', {
      params: { path: { id } },
    }),
  )
}

export function rejectRefundRequest(
  id: string,
  reason: string,
): Promise<RefundRequest> {
  return callApi<RefundRequest>(() =>
    apiClient.POST('/v1/support/refund-requests/{id}/reject', {
      params: { path: { id } },
      body: { reason },
    }),
  )
}

export function getReconciliationItems(params: {
  page: number
  limit: number
  status?: ReconciliationStatus
}): Promise<ReconciliationItemPage> {
  return callApi<ReconciliationItemPage>(() =>
    apiClient.GET('/v1/support/reconciliation/items', {
      params: {
        query: {
          page: clampPage(params.page),
          limit: clampLimit(params.limit),
          ...(params.status ? { status: params.status } : {}),
        },
      },
    }),
  )
}

export function updateReconciliationItem(
  id: string,
  payload: { status: ReconciliationUpdateStatus; notes?: string },
): Promise<ReconciliationItem> {
  return callApi<ReconciliationItem>(() =>
    apiClient.PATCH('/v1/support/reconciliation/items/{id}', {
      params: { path: { id } },
      body: payload,
    }),
  )
}
