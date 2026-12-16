import { createElement } from 'react'
import type { SidebarItem } from '../../components/Sidebar'
import {
  AdminIcon,
  CustomersIcon,
  NotificationsIcon,
  PayIcon,
  PaymentsIcon,
  RefundsIcon,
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
    { label: en.nav.refunds, to: '/refunds', icon: createElement(RefundsIcon, { size: 17 }) },
    { label: en.nav.notifications, to: '/notifications', icon: createElement(NotificationsIcon, { size: 17 }) },
  ],
  agent: [
    { label: en.nav.customers, to: '/customers', icon: createElement(CustomersIcon, { size: 17 }) },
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

const ROLE_ROUTES: Record<UserRole, readonly string[]> = {
  customer: ['/wallet', '/pay', '/payments', '/refunds', '/notifications', '/design'],
  agent: ['/customers', '/wallet', '/pay', '/payments', '/design'],
  support: ['/support', '/design'],
  admin: ['/admin', '/design'],
}

export const CUSTOMER_ROLES: UserRole[] = ['customer', 'agent']

export function homeForRole(role: UserRole | undefined): string {
  return role ? ROLE_HOME[role] : ROLE_HOME.customer
}

export function navItemsForRole(role: UserRole | undefined): SidebarItem[] {
  return role ? ROLE_NAV[role] : []
}

export function allowedPathsForRole(role: UserRole | undefined): readonly string[] {
  return role ? ROLE_ROUTES[role] : []
}

/** Guards deep links so a user only restores routes belonging to their role. */
export function canAccessPath(
  role: UserRole | undefined,
  path: string,
): boolean {
  if (!role) return false
  const pathname = path.split(/[?#]/, 1)[0] ?? ''
  if (!pathname.startsWith('/')) return false

  return ROLE_ROUTES[role].some(
    (allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`),
  )
}

export function redirectTargetFromState(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('from' in state)) {
    return null
  }
  const from = (state as { from?: unknown }).from
  if (
    typeof from !== 'string' ||
    !from.startsWith('/') ||
    from.startsWith('//')
  ) {
    return null
  }
  return from
}

export function postAuthTarget(
  role: UserRole | undefined,
  state: unknown,
): string {
  const requested = redirectTargetFromState(state)
  if (requested && canAccessPath(role, requested)) {
    return requested
  }
  return homeForRole(role)
}
