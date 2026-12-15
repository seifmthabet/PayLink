import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { AmountDisplay, StatusBanner } from '../../components/Financial'
import { XCircleIcon } from '../../components/Icons'
import type { InquiryResponse } from '../../api/types'
import { en } from '../../i18n/en'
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
    <Card variant="elevated" className="pay-step">
      <section aria-labelledby="pay-review-heading">
        <h2 className="pay-step__heading" id="pay-review-heading">
          {strings.reviewTitle}
        </h2>

        {refreshed ? (
          <div className="pay-notice">
            <StatusBanner
              tone="warning"
              title="Price updated"
              description={strings.priceRefreshed}
            />
          </div>
        ) : null}

        {error ? (
          <p className="form-error pay-notice" role="alert">
            <span className="form-error__icon" aria-hidden="true">
              <XCircleIcon size={16} />
            </span>
            <span>{error}</span>
          </p>
        ) : null}

        <dl className="pay-totals">
          <div className="pay-totals__row">
            <dt>{topUp ? strings.topUpAmount : strings.billAmount}</dt>
            <dd>
              <AmountDisplay value={billAmount} size="md" />
            </dd>
          </div>
          <div className="pay-totals__row">
            <dt>{strings.serviceFee}</dt>
            <dd>
              <AmountDisplay value={serviceFee} size="md" />
            </dd>
          </div>
          <div className="pay-totals__row pay-totals__row--total">
            <dt>{strings.total}</dt>
            <dd>
              <AmountDisplay value={total} size="lg" />
            </dd>
          </div>
        </dl>

        {expiry ? (
          <p className="pay-note">
            {strings.validUntil}{' '}
            <time className="tabular" dateTime={inquiry.expiresAt}>
              {expiry}
            </time>
            .
          </p>
        ) : null}

        <p className="pay-note">{strings.reviewNote}</p>

        <div className="pay-actions">
          <Button variant="secondary" onClick={onBack} disabled={pending}>
            {strings.back}
          </Button>
          <Button onClick={onPay} loading={pending}>
            {pending ? strings.paying : strings.payNow}
          </Button>
        </div>
      </section>
    </Card>
  )
}
