import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { SupportNav } from '../features/support/SupportNav'
import { SupportReconciliationSection } from '../features/support/SupportReconciliationSection'
import '../features/support/support.css'

const strings = en.pages.support

export function SupportReconciliationPage() {
  return (
    <>
      <PageTitle
        title={strings.reconciliation.title}
        description={strings.reconciliation.description}
      />
      <SupportNav />
      <SupportReconciliationSection />
    </>
  )
}
