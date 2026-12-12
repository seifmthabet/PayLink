import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { getPayment, getPayments } from './api'

export const PAYMENTS_PAGE_SIZE = 20

export const paymentKeys = {
  all: ['payments'] as const,
  list: ['payments', 'list'] as const,
  detail: (reference: string) => ['payments', 'detail', reference] as const,
}

/**
 * The contract offers page/limit rather than a cursor, so "Load more" walks
 * page numbers. The API keyset is stable enough for the demo.
 */
export function usePaymentsQuery() {
  return useInfiniteQuery({
    queryKey: paymentKeys.list,
    queryFn: ({ pageParam }) => getPayments(pageParam, PAYMENTS_PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const pagination = lastPage.pagination
      if (!pagination?.page || !pagination.totalPages) {
        return undefined
      }
      return pagination.page < pagination.totalPages
        ? pagination.page + 1
        : undefined
    },
  })
}

export function usePaymentQuery(reference: string) {
  return useQuery({
    queryKey: paymentKeys.detail(reference),
    queryFn: () => getPayment(reference),
    enabled: reference !== '',
  })
}
