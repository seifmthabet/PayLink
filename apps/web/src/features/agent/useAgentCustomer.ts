import { useContext } from 'react'
import { AgentCustomerContext } from './AgentCustomerContextDef'
import type { AgentCustomerContextValue } from './AgentCustomerContextDef'

export function useAgentCustomer(): AgentCustomerContextValue {
  return useContext(AgentCustomerContext)
}
