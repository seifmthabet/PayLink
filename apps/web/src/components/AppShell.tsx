import { Outlet } from 'react-router-dom'
import { Layout } from './Layout'
import { useAuth } from '../features/auth/useAuth'
import { homeForRole, navItemsForRole } from '../features/auth/roles'

export function AppShell() {
  const { user, logout } = useAuth()

  if (!user) {
    return null
  }

  return (
    <Layout
      sidebarItems={navItemsForRole(user.role)}
      user={user}
      onLogout={logout}
      homePath={homeForRole(user.role)}
    >
      <Outlet />
    </Layout>
  )
}
