import { apiClient } from '../../api/client'
import { callApi, callApiWithMeta } from '../../api/errors'
import type { ApiCallResult } from '../../api/errors'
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

export function createPaymentWithMeta(
  inquiryId: string,
  idempotencyKey: string,
): Promise<ApiCallResult<Payment>> {
  return callApiWithMeta<Payment>(() =>
    apiClient.POST('/v1/payments', {
      body: { inquiryId },
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}

export function createAgentPaymentWithMeta(
  inquiryId: string,
  customerId: string,
  idempotencyKey: string,
): Promise<ApiCallResult<Payment>> {
  return callApiWithMeta<Payment>(() =>
    apiClient.POST('/v1/agent/payments', {
      body: { inquiryId, customerId },
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}

export function createPayment(
  inquiryId: string,
  idempotencyKey: string,
): Promise<Payment> {
  return createPaymentWithMeta(inquiryId, idempotencyKey).then(
    (res) => res.data,
  )
}
