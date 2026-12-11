import { EmptyState } from '../components/EmptyState'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'

const strings = en.pages.payments

export function PaymentsPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <EmptyState
        title={strings.emptyTitle}
        description={strings.emptyDescription}
      />
    </>
  )
}
