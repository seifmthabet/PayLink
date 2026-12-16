import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { SearchIcon } from '../../components/Icons'
import { SkeletonCard } from '../../components/Skeleton'
import { AppError, requestIdOf, userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { useSupportPaymentQuery } from './queries'
import { SupportPaymentView } from './SupportPaymentView'

const strings = en.pages.support

export function SupportSearch() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlReference = (searchParams.get('reference') ?? '').trim()
  const [value, setValue] = useState(urlReference)
  const [reference, setReference] = useState(urlReference)

  useEffect(() => {
    if (urlReference && urlReference !== reference) {
      setValue(urlReference)
      setReference(urlReference)
    }
  }, [reference, urlReference])

  const query = useSupportPaymentQuery(reference)
  const notFound =
    query.error instanceof AppError && query.error.status === 404

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    const nextRef = value.trim()
    setReference(nextRef)
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (!nextRef) {
          next.delete('reference')
        } else {
          next.set('reference', nextRef)
        }
        return next
      },
      { replace: true },
    )
  }

  return (
    <Card variant="elevated" className="support-lookup">
      <section aria-labelledby="support-lookup">
        <h2 className="support-heading" id="support-lookup">
          {strings.lookupTitle}
        </h2>

        <form className="support-form support-form--inline" onSubmit={submit}>
          <div className="support-form__grow">
            <Field
              label={strings.referenceLabel}
              hint={strings.referenceHint}
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="PL-2026-00000042"
              leadingIcon={<SearchIcon size={16} />}
              autoComplete="off"
            />
          </div>
          <div className="support-form__submit">
            <Button type="submit" loading={query.isFetching}>
              {strings.search}
            </Button>
          </div>
        </form>

        {reference === '' ? null : query.isPending ? (
          <div className="support-loading">
            <SkeletonCard rows={3} />
          </div>
        ) : notFound ? (
          <p className="support-note" role="status">
            {strings.notFound}
          </p>
        ) : query.isError ? (
          <div className="support-loading">
            <ErrorState
              message={userMessage(query.error)}
              requestId={requestIdOf(query.error)}
              onRetry={() => {
                void query.refetch()
              }}
            />
          </div>
        ) : query.data ? (
          <SupportPaymentView payment={query.data} />
        ) : null}
      </section>
    </Card>
  )
}
