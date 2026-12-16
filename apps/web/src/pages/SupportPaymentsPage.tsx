import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { SupportNav } from '../features/support/SupportNav'
import { SupportPaymentsSection } from '../features/support/SupportPaymentsSection'
import '../features/support/support.css'

const strings = en.pages.support

export function SupportPaymentsPage() {
  return (
    <>
      <PageTitle
        title={strings.payments.title}
        description={strings.payments.description}
      />
      <SupportNav />
      <SupportPaymentsSection />
    </>
  )
}
