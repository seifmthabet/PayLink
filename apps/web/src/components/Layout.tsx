import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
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
  children: ReactNode
}

export function Layout({
  sidebarItems,
  user,
  onLogout,
  homePath,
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
        <span className="layout__wordmark">{en.app.name}</span>
        <button
          ref={menuButtonRef}
          type="button"
          className="layout__menu"
          aria-expanded={sidebarOpen}
          aria-controls="app-sidebar"
          onClick={() => setSidebarOpen((open) => !open)}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M2 4h12M2 8h12M2 12h12"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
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
          ×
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
        <div className="layout__content">{children}</div>
      </main>
    </div>
  )
}
