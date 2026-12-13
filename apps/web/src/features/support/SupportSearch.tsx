import { useState } from 'react'
import { Button } from '../../components/Button'
import { ErrorState } from '../../components/ErrorState'
import { Field } from '../../components/Field'
import { Spinner } from '../../components/Spinner'
import { AppError, userMessage } from '../../api/errors'
import { en } from '../../i18n/en'
import { useSupportPaymentQuery } from './queries'
import { SupportPaymentView } from './SupportPaymentView'

const strings = en.pages.support

export function SupportSearch() {
  const [value, setValue] = useState('')
  const [reference, setReference] = useState('')
  const query = useSupportPaymentQuery(reference)
  const notFound =
    query.error instanceof AppError && query.error.status === 404

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setReference(value.trim())
  }

  return (
    <section className="support-lookup" aria-labelledby="support-lookup">
      <h2 className="support-heading" id="support-lookup">
        {strings.lookupTitle}
      </h2>

      <form className="support-form" onSubmit={submit}>
        <Field
          label={strings.referenceLabel}
          hint={strings.referenceHint}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="PL-2026-00000042"
          autoComplete="off"
        />
        <div>
          <Button type="submit" loading={query.isFetching}>
            {strings.search}
          </Button>
        </div>
      </form>

      {reference === '' ? null : query.isPending ? (
        <div className="support-loading">
          <Spinner size="sm" decorative />
          <p>{en.common.loading}…</p>
        </div>
      ) : notFound ? (
        <p className="support-note" role="status">
          {strings.notFound}
        </p>
      ) : query.isError ? (
        <ErrorState
          message={userMessage(query.error)}
          onRetry={() => {
            void query.refetch()
          }}
        />
      ) : query.data ? (
        <SupportPaymentView payment={query.data} />
      ) : null}
    </section>
  )
}
