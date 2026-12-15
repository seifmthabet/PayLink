import { createElement } from 'react'
import type { SidebarItem } from '../../components/Sidebar'
import {
  AdminIcon,
  PayIcon,
  PaymentsIcon,
  SupportIcon,
  WalletIcon,
} from '../../components/Icons'
import type { UserRole } from '../../api/types'
import { en } from '../../i18n/en'

const ROLE_HOME: Record<UserRole, string> = {
  customer: '/wallet',
  agent: '/wallet',
  support: '/support',
  admin: '/admin',
}

const ROLE_NAV: Record<UserRole, SidebarItem[]> = {
  customer: [
    { label: en.nav.wallet, to: '/wallet', icon: createElement(WalletIcon, { size: 17 }) },
    { label: en.nav.pay, to: '/pay', icon: createElement(PayIcon, { size: 17 }) },
    { label: en.nav.payments, to: '/payments', icon: createElement(PaymentsIcon, { size: 17 }) },
  ],
  agent: [
    { label: en.nav.wallet, to: '/wallet', icon: createElement(WalletIcon, { size: 17 }) },
    { label: en.nav.pay, to: '/pay', icon: createElement(PayIcon, { size: 17 }) },
    { label: en.nav.payments, to: '/payments', icon: createElement(PaymentsIcon, { size: 17 }) },
  ],
  support: [
    { label: en.nav.support, to: '/support', icon: createElement(SupportIcon, { size: 17 }) },
  ],
  admin: [
    { label: en.nav.admin, to: '/admin', icon: createElement(AdminIcon, { size: 17 }) },
  ],
}

export const CUSTOMER_ROLES: UserRole[] = ['customer', 'agent']

export function homeForRole(role: UserRole | undefined): string {
  return role ? ROLE_HOME[role] : ROLE_HOME.customer
}

export function navItemsForRole(role: UserRole | undefined): SidebarItem[] {
  return role ? ROLE_NAV[role] : []
}

/** Guards deep links so a support user does not land on a customer page. */
export function canAccessPath(
  role: UserRole | undefined,
  path: string,
): boolean {
  if (path === '/design') return true

  const home = homeForRole(role)
  return path === home || path.startsWith(`${home}/`)
}
