import { createContext } from 'react'
import type { CustomerLookup } from '../../api/types'

export interface AgentCustomerContextValue {
  selectedCustomer: CustomerLookup | null
  selectCustomer: (customer: CustomerLookup | null) => void
  clearCustomer: () => void
}

export const AgentCustomerContext =
  createContext<AgentCustomerContextValue>({
    selectedCustomer: null,
    selectCustomer: () => undefined,
    clearCustomer: () => undefined,
  })
