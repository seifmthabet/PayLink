import { NavLink } from 'react-router-dom'
import { en } from '../../i18n/en'

const strings = en.pages.support

const SUPPORT_LINKS = [
  { to: '/support', label: strings.sections.overview, end: true },
  { to: '/support/users', label: strings.sections.users, end: false },
  { to: '/support/payments', label: strings.sections.payments, end: false },
  { to: '/support/refunds', label: strings.sections.refunds, end: false },
  {
    to: '/support/reconciliation',
    label: strings.sections.reconciliation,
    end: false,
  },
]

export function SupportNav() {
  return (
    <nav className="support-subnav" aria-label={strings.sectionsLabel}>
      {SUPPORT_LINKS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            [
              'support-subnav__link',
              isActive ? 'support-subnav__link--active' : '',
            ]
              .filter(Boolean)
              .join(' ')
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  )
}
