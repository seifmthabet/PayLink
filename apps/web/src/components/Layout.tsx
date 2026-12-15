import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { CloseIcon, MenuIcon } from './Icons'
import { Sidebar } from './Sidebar'
import type { SidebarItem } from './Sidebar'
import type { User } from '../api/types'
import { en } from '../i18n/en'
import './Layout.css'

interface LayoutProps {
  sidebarItems: SidebarItem[]
  user?: User | null
  onLogout?: () => void
  homePath?: string
  wide?: boolean
  children: ReactNode
}

export function Layout({
  sidebarItems,
  user,
  onLogout,
  homePath,
  wide = false,
  children,
}: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const restoreFocusRef = useRef(false)

  useEffect(() => {
    if (!sidebarOpen && restoreFocusRef.current) {
      restoreFocusRef.current = false
      menuButtonRef.current?.focus()
    }
  }, [sidebarOpen])

  useEffect(() => {
    if (!sidebarOpen) {
      return
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        restoreFocusRef.current = true
        setSidebarOpen(false)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [sidebarOpen])

  const closeSidebar = () => setSidebarOpen(false)

  const closeSidebarAndRestoreFocus = () => {
    restoreFocusRef.current = true
    setSidebarOpen(false)
  }

  return (
    <div className="layout" data-sidebar-open={sidebarOpen}>
      <a className="layout__skip" href="#main-content">
        {en.app.skipToContent}
      </a>

      <header className="layout__topbar">
        <span className="layout__wordmark">
          <span className="layout__wordmarkMark" aria-hidden="true">
            P
          </span>
          {en.app.name}
        </span>
        <button
          ref={menuButtonRef}
          type="button"
          className="layout__menu"
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          <MenuIcon size={16} />
          {en.nav.menu}
        </button>
      </header>

      <aside
        id="app-sidebar"
        className="layout__sidebar"
        data-open={sidebarOpen}
      >
        <button
          type="button"
          className="layout__close"
          aria-label={en.nav.closeMenu}
          onClick={closeSidebarAndRestoreFocus}
        >
          <CloseIcon size={16} />
        </button>
        <Sidebar
          items={sidebarItems}
          user={user}
          onLogout={onLogout}
          homePath={homePath}
          onNavigate={closeSidebar}
        />
      </aside>

      {sidebarOpen ? (
        <div
          className="layout__scrim"
          aria-hidden="true"
          onClick={closeSidebar}
        />
      ) : null}

      <main id="main-content" className="layout__main">
        <div
          className={`layout__content ${wide ? 'layout__content--wide' : ''}`}
        >
          {children}
        </div>
      </main>
    </div>
  )
}
