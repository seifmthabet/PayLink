import { Outlet, useLocation } from 'react-router-dom'
import { Layout } from './Layout'
import { AgentCustomerProvider } from '../features/agent/AgentCustomerContext'
import { useAuth } from '../features/auth/useAuth'
import { homeForRole, navItemsForRole } from '../features/auth/roles'

export function AppShell() {
  const { user, logout } = useAuth()
  const location = useLocation()

  if (!user) {
    return null
  }

  const isWideRoute =
    location.pathname.startsWith('/admin') ||
    location.pathname.startsWith('/support')

  return (
    <Layout
      sidebarItems={navItemsForRole(user.role)}
      user={user}
      onLogout={logout}
      homePath={homeForRole(user.role)}
      wide={isWideRoute}
    >
      <AgentCustomerProvider userId={user.id} role={user.role}>
        <Outlet />
      </AgentCustomerProvider>
    </Layout>
  )
}
