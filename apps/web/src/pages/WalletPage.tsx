import { EmptyState } from '../components/EmptyState'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import './WalletPage.css'

const strings = en.pages.wallet

export function WalletPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />

      <section
        className="wallet-summary"
        aria-labelledby="wallet-balance-label"
      >
        <p className="wallet-summary__label" id="wallet-balance-label">
          {strings.balanceLabel}
        </p>
        <p className="wallet-summary__amount">
          <span className="money">350.00</span>
          <span className="wallet-summary__currency">{en.common.currency}</span>
        </p>
      </section>

      <EmptyState
        title={strings.emptyTitle}
        description={strings.emptyDescription}
      />
    </>
  )
}
