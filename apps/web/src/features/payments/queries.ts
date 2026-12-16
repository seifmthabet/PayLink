import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { DEFAULT_LIMIT, nextPageFromMeta } from '../../lib/pagination'
import { getPayment, getPayments } from './api'
import type { PaymentStatus } from './api'

export const PAYMENTS_PAGE_SIZE = DEFAULT_LIMIT

export const paymentKeys = {
  all: ['payments'] as const,
  list: ['payments', 'list'] as const,
  listFiltered: (status?: PaymentStatus) =>
    ['payments', 'list', { status: status ?? 'all' }] as const,
  detail: (reference: string) => ['payments', 'detail', reference] as const,
}

/**
 * The contract offers page/limit rather than a cursor, so "Load more" walks
 * page numbers.
 */
export function usePaymentsQuery(status?: PaymentStatus) {
  return useInfiniteQuery({
    queryKey: paymentKeys.listFiltered(status),
    queryFn: ({ pageParam }) =>
      getPayments(pageParam, PAYMENTS_PAGE_SIZE, status),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => nextPageFromMeta(lastPage.pagination),
  })
}

export function usePaymentQuery(reference: string) {
  return useQuery({
    queryKey: paymentKeys.detail(reference),
    queryFn: () => getPayment(reference),
    enabled: reference !== '',
  })
}
