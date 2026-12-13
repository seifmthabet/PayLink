import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type {
  Biller,
  BillerDetails,
  InquiryRequest,
  InquiryResponse,
  Payment,
} from '../../api/types'

export function getBillers(): Promise<Biller[]> {
  return callApi<{ data?: Biller[] }>(() =>
    apiClient.GET('/v1/billers'),
  ).then((body) => body.data ?? [])
}

export function getBiller(code: string): Promise<BillerDetails> {
  return callApi<BillerDetails>(() =>
    apiClient.GET('/v1/billers/{code}', { params: { path: { code } } }),
  )
}

export function createInquiry(
  input: InquiryRequest,
): Promise<InquiryResponse> {
  return callApi<InquiryResponse>(() =>
    apiClient.POST('/v1/payments/inquiries', { body: input }),
  )
}

export function createPayment(
  inquiryId: string,
  idempotencyKey: string,
): Promise<Payment> {
  return callApi<Payment>(() =>
    apiClient.POST('/v1/payments', {
      body: { inquiryId },
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}
