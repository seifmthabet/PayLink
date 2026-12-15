import { Tag } from '../../components/Tag'
import { landing } from '../../i18n/landing.en'
import { addMoney, formatEgp } from '../../lib/money'

const strings = landing.hero.preview

/**
 * Decorative preview of the bill review card. Hidden from assistive tech
 * because the hero copy explains the same workflow.
 */
export function LandingPreview() {
  const total = addMoney(strings.amount, strings.fee)

  return (
    <div className="landing-preview" aria-hidden="true">
      <div className="landing-preview__card">
        <div className="landing-preview__header">
          <div>
            <span className="landing-preview__biller">{strings.biller}</span>
            <p className="landing-preview__ref mono-sm">{strings.reference}</p>
          </div>
          <Tag tone="green">{strings.status}</Tag>
        </div>

        <dl className="landing-preview__rows">
          <div className="landing-preview__row">
            <dt>{strings.amountLabel}</dt>
            <dd className="money">{formatEgp(strings.amount)}</dd>
          </div>
          <div className="landing-preview__row">
            <dt>{strings.feeLabel}</dt>
            <dd className="money">{formatEgp(strings.fee)}</dd>
          </div>
          <div className="landing-preview__row landing-preview__row--total">
            <dt>{strings.totalLabel}</dt>
            <dd className="money">{formatEgp(total)}</dd>
          </div>
        </dl>

        <span className="landing-preview__pay">{strings.pay}</span>
      </div>
    </div>
  )
}
