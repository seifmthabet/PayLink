import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { PaymentDetail, User } from '../../api/types'

export function getSupportPayment(reference: string): Promise<PaymentDetail> {
  return callApi<PaymentDetail>(() =>
    apiClient.GET('/v1/support/payments/{reference}', {
      params: { path: { reference } },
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
