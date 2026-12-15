import { Link } from 'react-router-dom'
import '../../components/Button.css'
import { CheckCircleIcon } from '../../components/Icons'
import { landing } from '../../i18n/landing.en'
import { LandingHeader } from './LandingHeader'
import { LandingPreview } from './LandingPreview'
import './landing.css'

const strings = landing
const year = new Date().getFullYear()

export function LandingPage() {
  return (
    <div className="landing" id="top">
      <a className="landing__skip" href="#main-content">
        {strings.skipToContent}
      </a>

      <LandingHeader />

      <main id="main-content" className="landing-main">
        <section className="landing-hero" aria-labelledby="landing-hero-title">
          <div className="landing-hero__copy">
            <p className="landing-hero__eyebrow">{strings.hero.eyebrow}</p>
            <h1 id="landing-hero-title" className="landing-hero__title">
              {strings.hero.title}
            </h1>
            <p className="landing-hero__description">
              {strings.hero.description}
            </p>
            <div className="landing-hero__actions">
              <Link className="btn btn--primary" to="/register">
                {strings.hero.primary}
              </Link>
              <Link className="btn btn--secondary" to="/login">
                {strings.hero.secondary}
              </Link>
            </div>
          </div>

          <LandingPreview />
        </section>

        <section
          className="landing-section"
          id="how-it-works"
          aria-labelledby="how-it-works-title"
        >
          <h2 className="landing-section__title" id="how-it-works-title">
            {strings.how.title}
          </h2>
          <ol className="landing-steps">
            {strings.how.steps.map((step, index) => (
              <li className="landing-step" key={step.title}>
                <span className="landing-step__number" aria-hidden="true">
                  {index + 1}
                </span>
                <div>
                  <h3 className="landing-step__title">{step.title}</h3>
                  <p className="landing-step__detail">{step.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section
          className="landing-section"
          id="bills"
          aria-labelledby="bills-title"
        >
          <h2 className="landing-section__title" id="bills-title">
            {strings.bills.title}
          </h2>
          <ul className="landing-bills">
            {strings.bills.items.map((item) => (
              <li className="landing-bill" key={item.name}>
                <span className="landing-bill__code mono-sm" aria-hidden="true">
                  {item.code}
                </span>
                <div className="landing-bill__text">
                  <span className="landing-bill__name">{item.name}</span>
                  <span className="landing-bill__detail">{item.detail}</span>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="landing-section"
          id="reliable"
          aria-labelledby="reliable-title"
        >
          <h2 className="landing-section__title" id="reliable-title">
            {strings.reliable.title}
          </h2>
          <ul className="landing-points">
            {strings.reliable.items.map((item) => (
              <li className="landing-point" key={item}>
                <span className="landing-point__mark" aria-hidden="true">
                  <CheckCircleIcon size={18} />
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="landing-section"
          id="agents"
          aria-labelledby="agents-title"
        >
          <div className="landing-agents">
            <h2 className="landing-section__title" id="agents-title">
              {strings.agents.title}
            </h2>
            <p className="landing-agents__body">{strings.agents.body}</p>
            <Link className="btn btn--primary" to="/register">
              {strings.agents.cta}
            </Link>
          </div>
        </section>

        <section
          className="landing-section"
          id="faq"
          aria-labelledby="faq-title"
        >
          <h2 className="landing-section__title" id="faq-title">
            {strings.faq.title}
          </h2>
          <div className="landing-faq">
            {strings.faq.items.map((item) => (
              <details className="landing-faq__item" key={item.question}>
                <summary
                  className="landing-faq__question"
                  onKeyDown={(event) => {
                    if (
                      !event.repeat &&
                      (event.key === 'Enter' || event.key === ' ')
                    ) {
                      event.preventDefault()
                      event.currentTarget.click()
                    }
                  }}
                >
                  {item.question}
                </summary>
                <p className="landing-faq__answer">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <div className="landing-footer__row">
            <p className="landing-footer__note">{strings.footer.note}</p>
            <nav aria-label={strings.footer.navLabel}>
              <ul className="landing-footer__links">
                <li>
                  <Link to="/login">{strings.footer.login}</Link>
                </li>
                <li>
                  <Link to="/register">{strings.footer.register}</Link>
                </li>
              </ul>
            </nav>
          </div>
          <p className="landing-footer__copyright">
            {strings.footer.copyright.replace('{year}', String(year))}
          </p>
        </div>
      </footer>
    </div>
  )
}
