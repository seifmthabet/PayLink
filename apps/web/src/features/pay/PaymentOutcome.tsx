import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/Button'
import type { Payment } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import type { PaymentOutcomeState } from './outcome'

const strings = en.pages.pay.outcome

/** How long the processing message stays visible before the detail page. */
export const PROCESSING_REDIRECT_MS = 1500

interface PaymentOutcomeProps {
  outcome: PaymentOutcomeState
  onRetry: () => void
  onStartOver: () => void
}

function PaymentTotals({ payment }: { payment: Payment }) {
  return (
    <dl className="pay-totals">
      {payment.reference ? (
        <div className="pay-totals__row">
          <dt>{strings.reference}</dt>
          <dd className="money">{payment.reference}</dd>
        </div>
      ) : null}
      {payment.amount ? (
        <div className="pay-totals__row">
          <dt>{strings.amount}</dt>
          <dd className="money">{formatEgp(payment.amount)}</dd>
        </div>
      ) : null}
      {payment.fee ? (
        <div className="pay-totals__row">
          <dt>{strings.fee}</dt>
          <dd className="money">{formatEgp(payment.fee)}</dd>
        </div>
      ) : null}
      {payment.total ? (
        <div className="pay-totals__row pay-totals__row--total">
          <dt>{strings.total}</dt>
          <dd className="money">{formatEgp(payment.total)}</dd>
        </div>
      ) : null}
    </dl>
  )
}

function PaymentLink({
  payment,
  label = strings.viewPayment,
}: {
  payment: Payment
  label?: string
}) {
  if (!payment.reference) {
    return null
  }
  return (
    <Link className="btn btn--primary" to={`/payments/${payment.reference}`}>
      {label}
    </Link>
  )
}

export function PaymentOutcome({
  outcome,
  onRetry,
  onStartOver,
}: PaymentOutcomeProps) {
  const navigate = useNavigate()
  const resultRef = useRef<HTMLElement>(null)

  const processingReference =
    outcome.kind === 'processing' ? outcome.payment.reference : undefined

  // Paying replaces the review step with this result. Move focus to it so a
  // keyboard or screen-reader user lands on the outcome instead of the top of
  // the document. Processing redirects on its own, so it keeps the focus.
  useEffect(() => {
    if (outcome.kind === 'processing') {
      return
    }
    resultRef.current?.focus()
  }, [outcome.kind])

  useEffect(() => {
    if (!processingReference) {
      return
    }

    const timer = setTimeout(() => {
      navigate(`/payments/${processingReference}`)
    }, PROCESSING_REDIRECT_MS)

    return () => clearTimeout(timer)
  }, [navigate, processingReference])

  if (outcome.kind === 'completed') {
    return (
      <section
        ref={resultRef}
        tabIndex={-1}
        className="pay-outcome"
        aria-labelledby="pay-outcome-heading"
        role="status"
      >
        <h2 className="pay-outcome__title" id="pay-outcome-heading">
          {strings.completedTitle}
        </h2>
        <p className="pay-outcome__description">
          {strings.completedDescription}
        </p>
        <PaymentTotals payment={outcome.payment} />
        <div className="pay-actions">
          <Button variant="ghost" onClick={onStartOver}>
            {strings.startOver}
          </Button>
          <PaymentLink payment={outcome.payment} />
        </div>
      </section>
    )
  }

  if (outcome.kind === 'failed' || outcome.kind === 'refunded') {
    const refunded = outcome.kind === 'refunded'
    return (
      <section
        ref={resultRef}
        tabIndex={-1}
        className="pay-outcome"
        aria-labelledby="pay-outcome-heading"
        role="status"
      >
        <h2 className="pay-outcome__title" id="pay-outcome-heading">
          {refunded ? strings.refundedTitle : strings.failedTitle}
        </h2>
        <p className="pay-outcome__description">
          {outcome.payment.failureReason ?? strings.defaultFailure}
        </p>
        <p className="pay-outcome__note">{strings.moneyReturned}</p>
        <PaymentTotals payment={outcome.payment} />
        <div className="pay-actions">
          <Button variant="ghost" onClick={onStartOver}>
            {strings.startOver}
          </Button>
          <PaymentLink payment={outcome.payment} />
        </div>
      </section>
    )
  }

  if (outcome.kind === 'rejected') {
    return (
      <section
        ref={resultRef}
        tabIndex={-1}
        className="pay-outcome"
        aria-labelledby="pay-outcome-heading"
        role="alert"
      >
        <h2 className="pay-outcome__title" id="pay-outcome-heading">
          {strings.rejectedTitle}
        </h2>
        <p className="pay-outcome__description">{outcome.message}</p>
        <p className="pay-outcome__note">{strings.nothingCharged}</p>
        {outcome.requestId ? (
          <p className="pay-outcome__meta">
            <span>{strings.requestId}</span>{' '}
            <span className="money">{outcome.requestId}</span>
          </p>
        ) : null}
        <div className="pay-actions">
          <Link className="btn btn--ghost" to="/payments">
            {strings.checkPayments}
          </Link>
          <Button onClick={onStartOver}>{strings.startOver}</Button>
        </div>
      </section>
    )
  }

  if (outcome.kind === 'network') {
    return (
      <section
        ref={resultRef}
        tabIndex={-1}
        className="pay-outcome"
        aria-labelledby="pay-outcome-heading"
        role="alert"
      >
        <h2 className="pay-outcome__title" id="pay-outcome-heading">
          {strings.networkTitle}
        </h2>
        <p className="pay-outcome__description">{outcome.message}</p>
        <div className="pay-actions">
          <Link className="btn btn--ghost" to="/payments">
            {strings.checkPayments}
          </Link>
          <Button onClick={onRetry}>{strings.tryAgain}</Button>
        </div>
      </section>
    )
  }

  return (
    <section
      ref={resultRef}
      tabIndex={-1}
      className="pay-outcome"
      aria-labelledby="pay-outcome-heading"
      role="status"
    >
      <h2 className="pay-outcome__title" id="pay-outcome-heading">
        {strings.processingTitle}
      </h2>
      <p className="pay-outcome__description">{strings.processing}</p>
      <div className="pay-actions">
        <PaymentLink payment={outcome.payment} />
      </div>
    </section>
  )
}
