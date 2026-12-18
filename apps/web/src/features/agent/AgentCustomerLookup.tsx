import type { ReactNode } from 'react'
import { Tag } from '../../components/Tag'
import { UnderDevelopment } from '../../components/UnderDevelopment'
import type { CustomerLookup } from '../../api/types'
import { en } from '../../i18n/en'
import './agent.css'

const strings = en.pages.agent

interface AgentCustomerLookupProps {
  title?: string
  description?: string
  embedded?: boolean
  onSelectCustomer?: (customer: CustomerLookup) => void
  onClearCustomer?: () => void
  renderSelectedActions?: (customer: CustomerLookup) => ReactNode
}

export function CustomerStatusTags({ customer }: { customer: CustomerLookup }) {
  const verification = customer.verificationLevel
  const status = customer.status

  return (
    <div className="agent-customer-card__tags">
      {verification ? (
        <Tag tone={verification === 'verified' ? 'green' : 'gray'}>
          {`${strings.verificationLabel}: ${strings.verificationLevel[verification]}`}
        </Tag>
      ) : null}
      {status ? (
        <Tag tone={status === 'active' ? 'green' : 'red'}>
          {`${strings.statusLabel}: ${strings.accountStatus[status]}`}
        </Tag>
      ) : null}
    </div>
  )
}

export function AgentCustomerLookup({
  title = strings.lookupTitle,
  description = strings.lookupHint,
  embedded = false,
}: AgentCustomerLookupProps) {
  return (
    <UnderDevelopment
      title={title}
      description={description}
      embedded={embedded}
    />
  )
}
