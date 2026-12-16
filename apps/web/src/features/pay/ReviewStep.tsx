import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import {
  AmountDisplay,
  ReferenceId,
  StatusBanner,
} from '../../components/Financial'
import { XCircleIcon } from '../../components/Icons'
import type {
  AmountMode,
  CustomerLookup,
  InquiryResponse,
} from '../../api/types'
import { en } from '../../i18n/en'
import { compareMoney, formatEgp, isValidAmount, subMoney } from '../../lib/money'
import { formatExpiry } from './format'

const strings = en.pages.pay

interface AccountLimits {
  singlePaymentLimit?: string
  dailyLimit?: string
}

interface ReviewStepProps {
  inquiry: InquiryResponse
  amountMode: AmountMode
  customer?: CustomerLookup | null
  availableBalance?: string
  walletCurrency?: string
  limits?: AccountLimits
  refreshed: boolean
  error: string | null
  pending: boolean
  onBack: () => void
  onPay: () => void
}

function limitExceededValue(
  total: string,
  limits: AccountLimits | undefined,
): string | null {
  if (!limits) return null
  const candidates = [limits.singlePaymentLimit, limits.dailyLimit].filter(
    (value): value is string => Boolean(value && isValidAmount(value)),
  )
  if (candidates.length === 0 || !isValidAmount(total)) return null

  let exceeded: string | null = null
  for (const limit of candidates) {
    if (
      compareMoney(total, limit) > 0 &&
      (!exceeded || compareMoney(limit, exceeded) < 0)
    ) {
      exceeded = limit
    }
  }
  return exceeded
}

export function ReviewStep({
  inquiry,
  amountMode,
  customer = null,
  availableBalance,
  walletCurrency,
  limits,
  refreshed,
  error,
  pending,
  onBack,
  onPay,
}: ReviewStepProps) {
  const billAmount = inquiry.billAmount ?? '0.00'
  const serviceFee = inquiry.serviceFee ?? '0.00'
  const total = inquiry.totalAmount ?? billAmount
  const currency = inquiry.currency
  const openAmount = (inquiry.amountMode ?? amountMode) === 'open'
  const expiry = formatExpiry(inquiry.expiresAt)

  const hasBalance =
    typeof availableBalance === 'string' && isValidAmount(availableBalance)
  const balanceComparison =
    hasBalance && isValidAmount(total)
      ? compareMoney(availableBalance, total)
      : null
  const remainingBalance =
    hasBalance && balanceComparison !== null && balanceComparison >= 0
      ? subMoney(availableBalance, total)
      : null
  const shortfall =
    hasBalance && balanceComparison !== null && balanceComparison < 0
      ? subMoney(total, availableBalance)
      : null
  const exceededLimit = limitExceededValue(total, limits)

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

        {shortfall && availableBalance ? (
          <div className="pay-notice">
            <StatusBanner
              tone="warning"
              title={strings.insufficientBalanceTitle}
              description={strings.insufficientBalanceDescription(
                `${walletCurrency ?? currency ?? en.common.currency} ${shortfall}`,
                `${walletCurrency ?? currency ?? en.common.currency} ${availableBalance}`,
              )}
            />
          </div>
        ) : null}

        {exceededLimit ? (
          <div className="pay-notice">
            <StatusBanner
              tone="warning"
              title={strings.limitExceededTitle}
              description={strings.limitExceededDescription(
                formatEgp(exceededLimit),
              )}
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
          {customer ? (
            <div className="pay-totals__row">
              <dt>{strings.customerField}</dt>
              <dd>
                <span>{customer.name}</span>{' '}
                <span className="mono">{`(${customer.maskedPhone})`}</span>
              </dd>
            </div>
          ) : null}
          <div className="pay-totals__row">
            <dt>{openAmount ? strings.topUpAmount : strings.billAmount}</dt>
            <dd>
              <AmountDisplay
                value={billAmount}
                currency={currency}
                size="md"
              />
            </dd>
          </div>
          <div className="pay-totals__row">
            <dt>{strings.serviceFee}</dt>
            <dd>
              <AmountDisplay
                value={serviceFee}
                currency={currency}
                size="md"
              />
            </dd>
          </div>
          <div className="pay-totals__row pay-totals__row--total">
            <dt>{strings.total}</dt>
            <dd>
              <AmountDisplay value={total} currency={currency} size="lg" />
            </dd>
          </div>
          {inquiry.billerReference ? (
            <div className="pay-totals__row">
              <dt>{strings.billerReference}</dt>
              <dd>
                <ReferenceId value={inquiry.billerReference} />
              </dd>
            </div>
          ) : null}
          {hasBalance && availableBalance ? (
            <div className="pay-totals__row">
              <dt>{strings.availableBalance}</dt>
              <dd>
                <AmountDisplay
                  value={availableBalance}
                  currency={walletCurrency ?? currency}
                  size="sm"
                />
              </dd>
            </div>
          ) : null}
          {remainingBalance ? (
            <div className="pay-totals__row">
              <dt>{strings.remainingBalance}</dt>
              <dd>
                <AmountDisplay
                  value={remainingBalance}
                  currency={walletCurrency ?? currency}
                  size="sm"
                />
              </dd>
            </div>
          ) : null}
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

        <p className="pay-note">
          {customer ? strings.agentWalletDebitNote : strings.reviewNote}
        </p>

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
