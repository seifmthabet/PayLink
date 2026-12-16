import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type {
  Schemas,
  Payment,
  PaymentDetail,
  PaymentStatus,
} from '../../api/types'

export type PaymentPage = Schemas['PaymentPage']

export function getPayments(
  page: number,
  limit: number,
  status?: PaymentStatus,
): Promise<PaymentPage> {
  return callApi<PaymentPage>(() =>
    apiClient.GET('/v1/payments', {
      params: { query: { page, limit, ...(status ? { status } : {}) } },
    }),
  )
}

export function getPayment(reference: string): Promise<PaymentDetail> {
  return callApi<PaymentDetail>(() =>
    apiClient.GET('/v1/payments/{reference}', {
      params: { path: { reference } },
    }),
  )
}

export type { Payment, PaymentDetail, PaymentStatus }
