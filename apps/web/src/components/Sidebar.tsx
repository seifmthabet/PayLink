import { useId, useState } from 'react'
import { NavLink } from 'react-router-dom'
import type { User } from '../api/types'
import { en } from '../i18n/en'
import './Sidebar.css'

export interface SidebarItem {
  label: string
  to: string
}

interface SidebarProps {
  items: SidebarItem[]
  onNavigate?: () => void
  user?: User | null
  onLogout?: () => void
  homePath?: string
}

export function Sidebar({
  items,
  onNavigate,
  user,
  onLogout,
  homePath = '/wallet',
}: SidebarProps) {
  const [accountOpen, setAccountOpen] = useState(false)
  const menuId = useId()
  const displayName = user?.name ?? user?.email ?? en.auth.menu
  const initial = displayName.trim().charAt(0).toUpperCase() || 'P'
  const roleLabel = user?.role ? en.auth.role[user.role] : ''

  const handleNavigate = () => {
    setAccountOpen(false)
    onNavigate?.()
  }

  return (
    <div className="sidebar">
      <NavLink className="sidebar__brand" to={homePath} onClick={handleNavigate}>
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
                onClick={handleNavigate}
              >
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {user ? (
        <div className="sidebar__account">
          <button
            type="button"
            className="sidebar__user"
            aria-expanded={accountOpen}
            aria-controls={menuId}
            onClick={() => setAccountOpen((open) => !open)}
          >
            <span className="sidebar__avatar" aria-hidden="true">
              {initial}
            </span>
            <span className="sidebar__userText">
              <span className="sidebar__userName">{displayName}</span>
              {roleLabel ? (
                <span className="sidebar__userRole">{roleLabel}</span>
              ) : null}
            </span>
          </button>

          {accountOpen ? (
            <div className="sidebar__menu" id={menuId}>
              {user.email ? (
                <p className="sidebar__menuEmail">{user.email}</p>
              ) : null}
              {onLogout ? (
                <button
                  type="button"
                  className="sidebar__logout"
                  onClick={() => {
                    setAccountOpen(false)
                    onLogout()
                  }}
                >
                  {en.auth.logout}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <p className="sidebar__footer">{en.app.tagline}</p>
      )}
    </div>
  )
}
