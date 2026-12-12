import { useQuery } from '@tanstack/react-query'
import { getBiller, getBillers } from './api'

export const payKeys = {
  billers: ['billers'] as const,
  biller: (code: string) => ['biller', code] as const,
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
