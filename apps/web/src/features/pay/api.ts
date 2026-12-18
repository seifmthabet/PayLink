import { apiClient } from '../../api/client'
import { callApi, callApiWithMeta } from '../../api/errors'
import type { ApiCallResult } from '../../api/errors'
import type {
  Biller,
  BillerDetails,
  InquiryRequest,
  InquiryResponse,
  Payment,
  PaymentRequest,
} from '../../api/types'

export type CreatePaymentPayload = Omit<PaymentRequest, 'amount'> & {
  amount?: string
}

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
  input: CreatePaymentPayload,
  idempotencyKey: string,
): Promise<ApiCallResult<Payment>> {
  return callApiWithMeta<Payment>(() =>
    apiClient.POST('/v1/payments', {
      body: input,
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}

export function createAgentPaymentWithMeta(
  input: CreatePaymentPayload,
  customerId: string,
  idempotencyKey: string,
): Promise<ApiCallResult<Payment>> {
  return callApiWithMeta<Payment>(() =>
    apiClient.POST('/v1/agent/payments', {
      body: { ...input, customerId },
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}

export function createPayment(
  input: CreatePaymentPayload,
  idempotencyKey: string,
): Promise<Payment> {
  return createPaymentWithMeta(input, idempotencyKey).then((res) => res.data)
}
