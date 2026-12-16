import { NavLink } from 'react-router-dom'
import { en } from '../../i18n/en'

const strings = en.pages.admin

const ADMIN_LINKS = [
  { to: '/admin', label: strings.sections.overview, end: true },
  { to: '/admin/users', label: strings.sections.users, end: false },
  { to: '/admin/promotions', label: strings.sections.promotions, end: false },
  { to: '/admin/settings', label: strings.sections.settings, end: false },
  {
    to: '/admin/reconciliation',
    label: strings.sections.reconciliation,
    end: false,
  },
  { to: '/admin/audit-log', label: strings.sections.auditLog, end: false },
]

export function AdminNav() {
  return (
    <nav className="admin-subnav" aria-label={strings.sectionsLabel}>
      {ADMIN_LINKS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            [
              'admin-subnav__link',
              isActive ? 'admin-subnav__link--active' : '',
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
