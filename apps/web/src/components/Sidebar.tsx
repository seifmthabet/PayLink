import { NavLink } from 'react-router-dom'
import { en } from '../i18n/en'
import './Sidebar.css'

export interface SidebarItem {
  label: string
  to: string
}

interface SidebarProps {
  items: SidebarItem[]
  onNavigate?: () => void
}

export function Sidebar({ items, onNavigate }: SidebarProps) {
  return (
    <div className="sidebar">
      <NavLink className="sidebar__brand" to="/wallet">
        <span className="sidebar__mark" aria-hidden="true">
          P
        </span>
        {en.app.name}
      </NavLink>

      <nav aria-label={en.nav.label}>
        <ul className="sidebar__list">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className="sidebar__link"
                onClick={onNavigate}
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <p className="sidebar__footer">{en.app.tagline}</p>
    </div>
  )
}
