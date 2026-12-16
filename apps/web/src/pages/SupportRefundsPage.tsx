import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { SupportNav } from '../features/support/SupportNav'
import { SupportRefundsSection } from '../features/support/SupportRefundsSection'
import '../features/support/support.css'

const strings = en.pages.support

export function SupportRefundsPage() {
  return (
    <>
      <PageTitle
        title={strings.refunds.title}
        description={strings.refunds.description}
      />
      <SupportNav />
      <SupportRefundsSection />
    </>
  )
}
