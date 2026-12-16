import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { RefundRequest, RefundRequestPage } from '../../api/types'
import { clampLimit, clampPage } from '../../lib/pagination'

export type RefundStatus = NonNullable<RefundRequest['status']>

export function getMyRefundRequests(
  page: number,
  limit: number,
  status?: RefundStatus,
): Promise<RefundRequestPage> {
  return callApi<RefundRequestPage>(() =>
    apiClient.GET('/v1/refund-requests', {
      params: {
        query: {
          page: clampPage(page),
          limit: clampLimit(limit),
          ...(status ? { status } : {}),
        },
      },
    }),
  )
}

export function createRefundRequest(
  reference: string,
  reason: string,
): Promise<RefundRequest> {
  return callApi<RefundRequest>(() =>
    apiClient.POST('/v1/payments/{reference}/refund-requests', {
      params: { path: { reference } },
      body: { reason },
    }),
  )
}

export type { RefundRequest, RefundRequestPage }
