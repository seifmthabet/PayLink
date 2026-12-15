import { CheckIcon } from '../../components/Icons'
import { en } from '../../i18n/en'

export type PayStep = 'biller' | 'details' | 'review' | 'outcome'

const order = ['biller', 'details', 'review'] as const

interface PayStepsProps {
  step: PayStep
}

export function PaySteps({ step }: PayStepsProps) {
  const active = step === 'outcome' ? 'review' : step
  const activeIndex = order.indexOf(active)

  return (
    <nav className="pay-steps" aria-label={en.pages.pay.stepLabel}>
      <ol className="pay-steps__list">
        {order.map((name, index) => {
          const isCurrent = active === name
          const isComplete = index < activeIndex || step === 'outcome'

          return (
            <li
              key={name}
              className={`pay-steps__item ${isComplete ? 'pay-steps__item--complete' : ''}`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <span className="pay-steps__number" aria-hidden="true">
                {isComplete && !isCurrent ? <CheckIcon size={12} /> : index + 1}
              </span>
              <span>{en.pages.pay.steps[name]}</span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
