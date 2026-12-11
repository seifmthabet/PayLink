import { useParams } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { ErrorState } from '../components/ErrorState'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'

const strings = en.pages.paymentDetail

export function PaymentDetailPage() {
  const { reference } = useParams<{ reference: string }>()

  const title = reference ? `${strings.title} ${reference}` : strings.title

  return (
    <>
      <PageTitle title={title} description={strings.description} />

      {reference ? (
        <>
          <p className="page-note">
            {strings.reference}:{' '}
            <span className="money">{reference}</span>
          </p>
          <EmptyState
            title={strings.emptyTitle}
            description={strings.emptyDescription}
          />
        </>
      ) : (
        <ErrorState message={strings.missingReference} />
      )}
    </>
  )
}
