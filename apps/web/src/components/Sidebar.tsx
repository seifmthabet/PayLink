import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import type { User } from '../api/types'
import { en } from '../i18n/en'
import { ChevronDownIcon, LogoutIcon } from './Icons'
import './Sidebar.css'

export interface SidebarItem {
  label: string
  to: string
  icon?: ReactNode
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
      <div className="sidebar__header">
        <NavLink
          className="sidebar__brand"
          to={homePath}
          onClick={handleNavigate}
        >
          <span className="sidebar__mark" aria-hidden="true">
            P
          </span>
          <span className="sidebar__brandText">
            <span className="sidebar__brandName">{en.app.name}</span>
            <span className="sidebar__brandSub">{en.app.description}</span>
          </span>
        </NavLink>
      </div>

      <nav className="sidebar__nav" aria-label={en.nav.label}>
        <ul className="sidebar__list">
          {items.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                className="sidebar__link"
                onClick={handleNavigate}
              >
                {item.icon ? (
                  <span className="sidebar__linkIcon" aria-hidden="true">
                    {item.icon}
                  </span>
                ) : null}
                <span>{item.label}</span>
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
            <span
              className={`sidebar__chevron ${accountOpen ? 'sidebar__chevron--open' : ''}`}
              aria-hidden="true"
            >
              <ChevronDownIcon size={14} />
            </span>
          </button>

          {accountOpen ? (
            <div className="sidebar__menu" id={menuId}>
              {user.email ? (
                <p className="sidebar__menuEmail">{user.email}</p>
              ) : null}
              {user.id ? (
                <p className="sidebar__menuId mono-sm">{user.id}</p>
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
                  <LogoutIcon size={15} />
                  <span>{en.auth.logout}</span>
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
