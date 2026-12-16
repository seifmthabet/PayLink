import { Link } from 'react-router-dom'
import { PageTitle } from '../components/PageTitle'
import { AgentCustomerLookup } from '../features/agent/AgentCustomerLookup'
import { en } from '../i18n/en'

const strings = en.pages.agent

export function AgentCustomersPage() {
  return (
    <>
      <PageTitle
        title={strings.customersTitle}
        description={strings.customersDescription}
      />
      <AgentCustomerLookup
        renderSelectedActions={() => (
          <>
            <Link className="btn btn--primary" to="/pay">
              {strings.payOnBehalfCta}
            </Link>
            <Link className="btn btn--secondary" to="/wallet?topup=1">
              {strings.topUpCashCta}
            </Link>
          </>
        )}
      />
    </>
  )
}
