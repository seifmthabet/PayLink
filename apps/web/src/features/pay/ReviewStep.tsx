import { Button } from '../../components/Button'
import type { InquiryResponse } from '../../api/types'
import { en } from '../../i18n/en'
import { formatEgp } from '../../lib/money'
import { formatExpiry } from './format'

const strings = en.pages.pay

interface ReviewStepProps {
  inquiry: InquiryResponse
  topUp: boolean
  refreshed: boolean
  error: string | null
  pending: boolean
  onBack: () => void
  onPay: () => void
}

export function ReviewStep({
  inquiry,
  topUp,
  refreshed,
  error,
  pending,
  onBack,
  onPay,
}: ReviewStepProps) {
  const billAmount = inquiry.billAmount ?? '0.00'
  const serviceFee = inquiry.serviceFee ?? '0.00'
  const total = inquiry.totalAmount ?? billAmount
  const expiry = formatExpiry(inquiry.expiresAt)

  return (
    <section className="pay-step" aria-labelledby="pay-review-heading">
      <h2 className="pay-step__heading" id="pay-review-heading">
        {strings.reviewTitle}
      </h2>

      {refreshed ? (
        <p className="pay-notice" role="status">
          {strings.priceRefreshed}
        </p>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <dl className="pay-totals">
        <div className="pay-totals__row">
          <dt>{topUp ? strings.topUpAmount : strings.billAmount}</dt>
          <dd className="money">{formatEgp(billAmount)}</dd>
        </div>
        <div className="pay-totals__row">
          <dt>{strings.serviceFee}</dt>
          <dd className="money">{formatEgp(serviceFee)}</dd>
        </div>
        <div className="pay-totals__row pay-totals__row--total">
          <dt>{strings.total}</dt>
          <dd className="money">{formatEgp(total)}</dd>
        </div>
      </dl>

      {expiry ? (
        <p className="pay-note">
          {strings.validUntil}{' '}
          <time dateTime={inquiry.expiresAt}>{expiry}</time>.
        </p>
      ) : null}

      <p className="pay-note">{strings.reviewNote}</p>

      <div className="pay-actions">
        <Button variant="ghost" onClick={onBack} disabled={pending}>
          {strings.back}
        </Button>
        <Button onClick={onPay} loading={pending}>
          {pending ? strings.paying : strings.payNow}
        </Button>
      </div>
    </section>
  )
}
