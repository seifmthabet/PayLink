import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { landing } from '../../i18n/landing.en'

const strings = landing.nav

const links = [
  { href: '#how-it-works', label: strings.howItWorks },
  { href: '#bills', label: strings.bills },
  { href: '#agents', label: strings.agents },
  { href: '#faq', label: strings.faq },
]

export function LandingHeader() {
  const [open, setOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        menuButton.current?.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className="landing-header">
      <div className="landing-header__inner">
        <a className="landing-wordmark" href="#top" onClick={close}>
          {landing.brand}
        </a>

        <button
          ref={menuButton}
          type="button"
          className="landing-header__menu"
          aria-expanded={open}
          aria-controls="landing-nav"
          onClick={() => setOpen((current) => !current)}
        >
          {strings.menu}
        </button>

        <nav
          id="landing-nav"
          className="landing-nav"
          data-open={open}
          aria-label={strings.label}
        >
          <ul className="landing-nav__links">
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href} onClick={close}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>

          <div className="landing-nav__actions">
            <Link className="btn btn--ghost" to="/login" onClick={close}>
              {strings.login}
            </Link>
            <Link className="btn btn--primary" to="/register" onClick={close}>
              {strings.start}
            </Link>
          </div>
        </nav>
      </div>
    </header>
  )
}
