import { useQuery } from '@tanstack/react-query'
import { getCurrentAccount } from '../auth/api'
import { getBiller, getBillers } from './api'

export const payKeys = {
  billers: ['billers'] as const,
  biller: (code: string) => ['biller', code] as const,
  accountLimits: ['auth', 'me', 'limits'] as const,
}

export function useBillersQuery() {
  return useQuery({
    queryKey: payKeys.billers,
    queryFn: getBillers,
    staleTime: 5 * 60_000,
  })
}

export function useBillerQuery(code: string) {
  return useQuery({
    queryKey: payKeys.biller(code),
    queryFn: () => getBiller(code),
    enabled: code !== '',
    staleTime: 5 * 60_000,
  })
}

export function useAccountLimitsQuery() {
  return useQuery({
    queryKey: payKeys.accountLimits,
    queryFn: getCurrentAccount,
    staleTime: 60_000,
    select: (account) => account.limits,
  })
}
