import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { CustomerLookup } from '../../api/types'

export function lookupCustomer(identifier: string): Promise<CustomerLookup> {
  return callApi<CustomerLookup>(() =>
    apiClient.GET('/v1/agent/customers/lookup', {
      params: { query: { identifier } },
    }),
  )
}

export type { CustomerLookup }
