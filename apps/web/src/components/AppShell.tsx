import { Outlet } from 'react-router-dom'
import { Layout } from './Layout'
import type { SidebarItem } from './Sidebar'
import { en } from '../i18n/en'

const navItems: SidebarItem[] = [
  { label: en.nav.wallet, to: '/wallet' },
  { label: en.nav.pay, to: '/pay' },
  { label: en.nav.payments, to: '/payments' },
  { label: en.nav.support, to: '/support' },
  { label: en.nav.admin, to: '/admin' },
  { label: en.nav.design, to: '/design' },
]

export function AppShell() {
  return (
    <Layout sidebarItems={navItems}>
      <Outlet />
    </Layout>
  )
}
