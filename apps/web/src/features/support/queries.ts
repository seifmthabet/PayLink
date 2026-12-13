import { useQuery } from '@tanstack/react-query'
import { getSupportPayment } from './api'

export const supportKeys = {
  payment: (reference: string) => ['support', 'payment', reference] as const,
}

export function useSupportPaymentQuery(reference: string) {
  return useQuery({
    queryKey: supportKeys.payment(reference),
    queryFn: () => getSupportPayment(reference),
    enabled: reference !== '',
    retry: false,
  })
}
