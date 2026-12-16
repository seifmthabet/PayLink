import { useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import {
  AmountDisplay,
  ReferenceId,
  StatusBanner,
} from '../../components/Financial'
import { Spinner } from '../../components/Spinner'
import { paymentFailureMessage } from '../../api/errors'
import type { CustomerLookup, Payment } from '../../api/types'
import { en } from '../../i18n/en'
import type { PaymentOutcomeState } from './outcome'

const strings = en.pages.pay.outcome

/** How long the processing message stays visible before the detail page. */
export const PROCESSING_REDIRECT_MS = 1500

interface PaymentOutcomeProps {
  outcome: PaymentOutcomeState
  customer?: CustomerLookup | null
  showCommission?: boolean
  onRetry: () => void
  onCheckAgain?: () => void
  onStartOver: () => void
}

function PaymentTotals({
  payment,
  customer,
  showCommission = false,
}: {
  payment: Payment
  customer?: CustomerLookup | null
  showCommission?: boolean
}) {
  const commissionVisible =
    (showCommission || Boolean(payment.agentId)) &&
    typeof payment.commission === 'string' &&
    payment.commission !== ''

  return (
    <dl className="pay-totals">
      {payment.reference ? (
        <div className="pay-totals__row">
          <dt>{strings.reference}</dt>
          <dd>
            <ReferenceId value={payment.reference} />
          </dd>
        </div>
      ) : null}
      {customer ? (
        <div className="pay-totals__row">
          <dt>{en.pages.pay.customerField}</dt>
          <dd>
            <span>{customer.name}</span>{' '}
            <span className="mono">{`(${customer.maskedPhone})`}</span>
          </dd>
        </div>
      ) : null}
      {payment.amount ? (
        <div className="pay-totals__row">
          <dt>{strings.amount}</dt>
          <dd>
            <AmountDisplay value={payment.amount} currency={payment.currency} />
          </dd>
        </div>
      ) : null}
      {payment.fee ? (
        <div className="pay-totals__row">
          <dt>{strings.fee}</dt>
          <dd>
            <AmountDisplay value={payment.fee} currency={payment.currency} />
          </dd>
        </div>
      ) : null}
      {commissionVisible && payment.commission ? (
        <div className="pay-totals__row">
          <dt>{en.pages.pay.commission}</dt>
          <dd>
            <AmountDisplay
              value={payment.commission}
              currency={payment.currency}
            />
          </dd>
        </div>
      ) : null}
      {payment.total ? (
        <div className="pay-totals__row pay-totals__row--total">
          <dt>{strings.total}</dt>
          <dd>
            <AmountDisplay
              value={payment.total}
              currency={payment.currency}
              size="lg"
            />
          </dd>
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
  customer = null,
  showCommission = false,
  onRetry,
  onCheckAgain,
  onStartOver,
}: PaymentOutcomeProps) {
  const navigate = useNavigate()
  const resultRef = useRef<HTMLElement>(null)

  const processingReference =
    outcome.kind === 'processing' ? outcome.payment.reference : undefined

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
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="status"
        >
          <StatusBanner
            tone="success"
            title={strings.completedTitle}
            description={strings.completedDescription}
          >
            {outcome.replayed ? (
              <p className="pay-outcome__bannerNote">{strings.replayedNote}</p>
            ) : null}
          </StatusBanner>
          <h2 className="sr-only" id="pay-outcome-heading">
            {strings.completedTitle}
          </h2>
          <PaymentTotals
            payment={outcome.payment}
            customer={customer}
            showCommission={showCommission}
          />
          <div className="pay-actions">
            <Button variant="secondary" onClick={onStartOver}>
              {strings.startOver}
            </Button>
            <PaymentLink payment={outcome.payment} />
          </div>
        </section>
      </Card>
    )
  }

  if (outcome.kind === 'failed' || outcome.kind === 'refunded') {
    const refunded = outcome.kind === 'refunded'
    const title = refunded ? strings.refundedTitle : strings.failedTitle
    return (
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="status"
        >
          <StatusBanner
            tone={refunded ? 'info' : 'error'}
            title={title}
            description={
              outcome.payment.failureReason ??
              paymentFailureMessage(outcome.payment.failureCode) ??
              strings.defaultFailure
            }
          >
            <p className="pay-outcome__bannerNote">{strings.moneyReturned}</p>
            {outcome.replayed ? (
              <p className="pay-outcome__bannerNote">{strings.replayedNote}</p>
            ) : null}
          </StatusBanner>
          <h2 className="sr-only" id="pay-outcome-heading">
            {title}
          </h2>
          <PaymentTotals
            payment={outcome.payment}
            customer={customer}
            showCommission={showCommission}
          />
          <div className="pay-actions">
            <Button variant="secondary" onClick={onStartOver}>
              {strings.startOver}
            </Button>
            <PaymentLink payment={outcome.payment} />
          </div>
        </section>
      </Card>
    )
  }

  if (outcome.kind === 'unknown') {
    return (
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="status"
        >
          <StatusBanner
            tone="unknown"
            title={strings.unknownTitle}
            description={strings.unknownDescription}
          >
            <p className="pay-outcome__bannerNote">{strings.unknownNote}</p>
            {outcome.replayed ? (
              <p className="pay-outcome__bannerNote">{strings.replayedNote}</p>
            ) : null}
          </StatusBanner>
          <h2 className="sr-only" id="pay-outcome-heading">
            {strings.unknownTitle}
          </h2>
          <PaymentTotals
            payment={outcome.payment}
            customer={customer}
            showCommission={showCommission}
          />
          <div className="pay-actions">
            <Link className="btn btn--secondary" to="/payments">
              {strings.checkPayments}
            </Link>
            <PaymentLink payment={outcome.payment} />
          </div>
        </section>
      </Card>
    )
  }

  if (outcome.kind === 'rejected') {
    const showInquiryRefresh =
      Boolean(onCheckAgain) &&
      (outcome.code === 'INQUIRY_EXPIRED' ||
        outcome.code === 'INQUIRY_NOT_FOUND' ||
        outcome.code === 'INQUIRY_ALREADY_USED')
    const showTopUpLink = outcome.code === 'INSUFFICIENT_FUNDS'
    const extraReason =
      outcome.payment?.failureReason &&
      outcome.payment.failureReason !== outcome.message
        ? outcome.payment.failureReason
        : undefined

    return (
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="alert"
        >
          <StatusBanner
            tone="error"
            role="alert"
            title={strings.rejectedTitle}
            description={outcome.message}
          >
            {extraReason ? (
              <p className="pay-outcome__bannerNote">
                {strings.billerReason}: {extraReason}
              </p>
            ) : null}
            <p className="pay-outcome__bannerNote">{strings.nothingCharged}</p>
          </StatusBanner>
          <h2 className="sr-only" id="pay-outcome-heading">
            {strings.rejectedTitle}
          </h2>
          {outcome.payment ? (
            <PaymentTotals
              payment={outcome.payment}
              customer={customer}
              showCommission={showCommission}
            />
          ) : null}
          {outcome.requestId ? (
            <p className="pay-outcome__meta">
              <span>{strings.requestId}</span>{' '}
              <span className="mono-sm">{outcome.requestId}</span>
            </p>
          ) : null}
          <div className="pay-actions">
            {showTopUpLink ? (
              <Link className="btn btn--secondary" to="/wallet">
                {strings.topUpWallet}
              </Link>
            ) : (
              <Link className="btn btn--secondary" to="/payments">
                {strings.checkPayments}
              </Link>
            )}
            {outcome.payment ? <PaymentLink payment={outcome.payment} /> : null}
            {showInquiryRefresh ? (
              <Button variant="secondary" onClick={onCheckAgain}>
                {strings.checkAgain}
              </Button>
            ) : null}
            <Button onClick={onStartOver}>{strings.startOver}</Button>
          </div>
        </section>
      </Card>
    )
  }

  if (outcome.kind === 'in_progress') {
    return (
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="alert"
        >
          <StatusBanner
            tone="warning"
            role="alert"
            title={strings.inProgressTitle}
            description={outcome.message || strings.inProgressDescription}
          />
          <h2 className="sr-only" id="pay-outcome-heading">
            {strings.inProgressTitle}
          </h2>
          {outcome.requestId ? (
            <p className="pay-outcome__meta">
              <span>{strings.requestId}</span>{' '}
              <span className="mono-sm">{outcome.requestId}</span>
            </p>
          ) : null}
          <div className="pay-actions">
            <Link className="btn btn--secondary" to="/payments">
              {strings.checkPayments}
            </Link>
            <Button onClick={onRetry}>{strings.tryAgain}</Button>
          </div>
        </section>
      </Card>
    )
  }

  if (outcome.kind === 'network') {
    return (
      <Card variant="elevated">
        <section
          ref={resultRef}
          tabIndex={-1}
          className="pay-outcome"
          aria-labelledby="pay-outcome-heading"
          role="alert"
        >
          <StatusBanner
            tone="warning"
            role="alert"
            title={strings.networkTitle}
            description={outcome.message}
          />
          <h2 className="sr-only" id="pay-outcome-heading">
            {strings.networkTitle}
          </h2>
          <div className="pay-actions">
            <Link className="btn btn--secondary" to="/payments">
              {strings.checkPayments}
            </Link>
            <Button onClick={onRetry}>{strings.tryAgain}</Button>
          </div>
        </section>
      </Card>
    )
  }

  return (
    <Card variant="elevated">
      <section
        ref={resultRef}
        tabIndex={-1}
        className="pay-outcome"
        aria-labelledby="pay-outcome-heading"
        role="status"
      >
        <StatusBanner
          tone="info"
          title={strings.processingTitle}
          description={strings.processing}
        >
          <div className="pay-outcome__processingRow">
            <Spinner size="sm" decorative />
            <span className="pay-outcome__bannerNote">
              {en.common.loading}…
            </span>
          </div>
          {outcome.replayed ? (
            <p className="pay-outcome__bannerNote">{strings.replayedNote}</p>
          ) : null}
        </StatusBanner>
        <h2 className="sr-only" id="pay-outcome-heading">
          {strings.processingTitle}
        </h2>
        <PaymentTotals payment={outcome.payment} />
        <div className="pay-actions">
          <PaymentLink payment={outcome.payment} />
        </div>
      </section>
    </Card>
  )
}
