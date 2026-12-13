import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { Schemas, TopUp, Wallet } from '../../api/types'

export type WalletTransactionPage = Schemas['WalletTransactionPage']
export type TopUpRequest = Schemas['TopUpRequest']
export type TopUpMethod = NonNullable<TopUpRequest['method']>

export function getWallet(): Promise<Wallet> {
  return callApi<Wallet>(() => apiClient.GET('/v1/wallet'))
}

export function getWalletTransactions(
  page: number,
  limit: number,
): Promise<WalletTransactionPage> {
  return callApi<WalletTransactionPage>(() =>
    apiClient.GET('/v1/wallet/transactions', {
      params: { query: { page, limit } },
    }),
  )
}

export function createTopUp(
  input: TopUpRequest,
  idempotencyKey: string,
): Promise<TopUp> {
  return callApi<TopUp>(() =>
    apiClient.POST('/v1/wallet/top-ups', {
      body: input,
      params: { header: { 'Idempotency-Key': idempotencyKey } },
    }),
  )
}
