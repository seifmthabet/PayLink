import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { listQueryKey } from '../../lib/pagination'
import {
  getReconciliationItems,
  getSupportPayment,
  getSupportRefundRequests,
  searchSupportPayments,
  searchSupportUsers,
} from './api'
import type {
  ReconciliationStatus,
  SearchSupportPaymentsParams,
  SearchSupportUsersParams,
  SupportRefundStatus,
} from './api'

export const supportKeys = {
  all: ['support'] as const,
  payment: (reference: string) => ['support', 'payment', reference] as const,
  usersAll: ['support-users'] as const,
  users: (params: { q: string; page: number; limit: number; status?: string }) =>
    listQueryKey('support-users', params),
  paymentsAll: ['support-payments'] as const,
  payments: (params: {
    page: number
    limit: number
    customerId?: string
    status?: string
    from?: string
    to?: string
  }) => listQueryKey('support-payments', params),
  refundsAll: ['support-refunds'] as const,
  refunds: (params: { page: number; limit: number; status?: string }) =>
    listQueryKey('support-refunds', params),
  reconciliationAll: ['support-reconciliation'] as const,
  reconciliation: (params: { page: number; limit: number; status?: string }) =>
    listQueryKey('support-reconciliation', params),
}

export function useSupportPaymentQuery(reference: string) {
  return useQuery({
    queryKey: supportKeys.payment(reference),
    queryFn: () => getSupportPayment(reference),
    enabled: reference !== '',
    retry: false,
  })
}

export function useSupportUsersQuery(
  params: SearchSupportUsersParams,
  enabled: boolean,
) {
  return useQuery({
    queryKey: supportKeys.users({ ...params }),
    queryFn: () => searchSupportUsers(params),
    enabled: enabled && params.q.trim().length >= 3,
    placeholderData: keepPreviousData,
  })
}

export function useSupportPaymentsQuery(params: SearchSupportPaymentsParams) {
  return useQuery({
    queryKey: supportKeys.payments({ ...params }),
    queryFn: () => searchSupportPayments(params),
    placeholderData: keepPreviousData,
  })
}

export function useSupportRefundRequestsQuery(params: {
  page: number
  limit: number
  status?: SupportRefundStatus
}) {
  return useQuery({
    queryKey: supportKeys.refunds({ ...params }),
    queryFn: () => getSupportRefundRequests(params),
    placeholderData: keepPreviousData,
  })
}

export function useReconciliationItemsQuery(params: {
  page: number
  limit: number
  status?: ReconciliationStatus
}) {
  return useQuery({
    queryKey: supportKeys.reconciliation({ ...params }),
    queryFn: () => getReconciliationItems(params),
    placeholderData: keepPreviousData,
  })
}
