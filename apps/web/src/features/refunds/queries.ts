import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { DEFAULT_LIMIT, listQueryKey } from '../../lib/pagination'
import { getMyRefundRequests } from './api'
import type { RefundStatus } from './api'

export const REFUNDS_PAGE_SIZE = DEFAULT_LIMIT

export const refundKeys = {
  all: ['refunds'] as const,
  list: (params: { page: number; limit: number; status?: RefundStatus }) =>
    listQueryKey('refunds', params),
  forPayment: (reference: string) => ['refunds', 'payment', reference] as const,
}

export function useMyRefundRequestsQuery(
  page: number,
  limit: number,
  status?: RefundStatus,
) {
  return useQuery({
    queryKey: refundKeys.list({ page, limit, status }),
    queryFn: () => getMyRefundRequests(page, limit, status),
    placeholderData: keepPreviousData,
  })
}

export function usePaymentRefundRequestQuery(
  reference: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: refundKeys.forPayment(reference),
    queryFn: async () => {
      const page = await getMyRefundRequests(1, 100)
      return (
        (page.data ?? []).find(
          (item) => item.paymentReference === reference,
        ) ?? null
      )
    },
    enabled: enabled && reference !== '',
  })
}
