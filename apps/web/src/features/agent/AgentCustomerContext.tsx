import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { CustomerLookup, UserRole } from '../../api/types'
import { AgentCustomerContext } from './AgentCustomerContextDef'

interface AgentCustomerProviderProps {
  userId?: string
  role?: UserRole
  children: ReactNode
}

export function AgentCustomerProvider({
  userId,
  role,
  children,
}: AgentCustomerProviderProps) {
  const [selectedCustomer, setSelectedCustomer] =
    useState<CustomerLookup | null>(null)

  useEffect(() => {
    setSelectedCustomer(null)
  }, [userId, role])

  const selectCustomer = useCallback((customer: CustomerLookup | null) => {
    setSelectedCustomer(customer)
  }, [])

  const clearCustomer = useCallback(() => {
    setSelectedCustomer(null)
  }, [])

  const value = useMemo(
    () => ({
      selectedCustomer: role === 'agent' ? selectedCustomer : null,
      selectCustomer,
      clearCustomer,
    }),
    [clearCustomer, role, selectCustomer, selectedCustomer],
  )

  return (
    <AgentCustomerContext.Provider value={value}>
      {children}
    </AgentCustomerContext.Provider>
  )
}
