import { useQuery } from '@tanstack/react-query'
import {
  getAdminBillers,
  getDailyTotals,
  getFeeRules,
} from './api'

export const adminKeys = {
  billers: ['admin', 'billers'] as const,
  feeRules: ['admin', 'fee-rules'] as const,
  dailyTotals: (date: string) => ['admin', 'daily-totals', date] as const,
}

export function useAdminBillersQuery() {
  return useQuery({
    queryKey: adminKeys.billers,
    queryFn: getAdminBillers,
  })
}

export function useFeeRulesQuery() {
  return useQuery({
    queryKey: adminKeys.feeRules,
    queryFn: getFeeRules,
  })
}

export function useDailyTotalsQuery(date: string) {
  return useQuery({
    queryKey: adminKeys.dailyTotals(date),
    queryFn: () => getDailyTotals(date),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(date),
  })
}
