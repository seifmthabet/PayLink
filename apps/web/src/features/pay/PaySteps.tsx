import { en } from '../../i18n/en'

export type PayStep = 'biller' | 'details' | 'review' | 'outcome'

const order = ['biller', 'details', 'review'] as const

interface PayStepsProps {
  step: PayStep
}

export function PaySteps({ step }: PayStepsProps) {
  const active = step === 'outcome' ? 'review' : step

  return (
    <nav className="pay-steps" aria-label={en.pages.pay.stepLabel}>
      <ol className="pay-steps__list">
        {order.map((name, index) => (
          <li
            key={name}
            className="pay-steps__item"
            aria-current={active === name ? 'step' : undefined}
          >
            <span className="pay-steps__number">{index + 1}</span>
            {en.pages.pay.steps[name]}
          </li>
        ))}
      </ol>
    </nav>
  )
}
