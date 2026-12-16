import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { Layout } from './components/Layout'
import { Spinner } from './components/Spinner'
import { DesignPage } from './pages/DesignPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PayPage } from './pages/PayPage'
import { PaymentDetailPage } from './pages/PaymentDetailPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { WalletPage } from './features/wallet/WalletPage'
import { LoginPage } from './features/auth/LoginPage'
import { RegisterPage } from './features/auth/RegisterPage'
import { AnonymousOnly, RequireAuth, RequireRole } from './features/auth/guards'
import { CUSTOMER_ROLES, homeForRole, navItemsForRole } from './features/auth/roles'
import { useAuth } from './features/auth/useAuth'

const LandingPage = lazy(() =>
  import('./features/landing/LandingPage').then((module) => ({
    default: module.LandingPage,
  })),
)

const RefundsPage = lazy(() =>
  import('./pages/RefundsPage').then((module) => ({
    default: module.RefundsPage,
  })),
)

const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage').then((module) => ({
    default: module.NotificationsPage,
  })),
)

const AgentCustomersPage = lazy(() =>
  import('./pages/AgentCustomersPage').then((module) => ({
    default: module.AgentCustomersPage,
  })),
)

const SupportPage = lazy(() =>
  import('./pages/SupportPage').then((module) => ({
    default: module.SupportPage,
  })),
)

const SupportUsersPage = lazy(() =>
  import('./pages/SupportUsersPage').then((module) => ({
    default: module.SupportUsersPage,
  })),
)

const SupportPaymentsPage = lazy(() =>
  import('./pages/SupportPaymentsPage').then((module) => ({
    default: module.SupportPaymentsPage,
  })),
)

const SupportRefundsPage = lazy(() =>
  import('./pages/SupportRefundsPage').then((module) => ({
    default: module.SupportRefundsPage,
  })),
)

const SupportReconciliationPage = lazy(() =>
  import('./pages/SupportReconciliationPage').then((module) => ({
    default: module.SupportReconciliationPage,
  })),
)

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((module) => ({
    default: module.AdminPage,
  })),
)

const AdminUsersPage = lazy(() =>
  import('./pages/AdminUsersPage').then((module) => ({
    default: module.AdminUsersPage,
  })),
)

const AdminPromotionsPage = lazy(() =>
  import('./pages/AdminPromotionsPage').then((module) => ({
    default: module.AdminPromotionsPage,
  })),
)

const AdminSettingsPage = lazy(() =>
  import('./pages/AdminSettingsPage').then((module) => ({
    default: module.AdminSettingsPage,
  })),
)

const AdminReconciliationPage = lazy(() =>
  import('./pages/AdminReconciliationPage').then((module) => ({
    default: module.AdminReconciliationPage,
  })),
)

const AdminAuditLogPage = lazy(() =>
  import('./pages/AdminAuditLogPage').then((module) => ({
    default: module.AdminAuditLogPage,
  })),
)

function RouteLoading() {
  return (
    <div className="page-narrow">
      <Spinner />
    </div>
  )
}

function LandingRoute() {
  const { status, user } = useAuth()

  if (status === 'loading') {
    return <RouteLoading />
  }

  if (status === 'authenticated') {
    return <Navigate to={homeForRole(user?.role)} replace />
  }

  return (
    <Suspense fallback={<RouteLoading />}>
      <LandingPage />
    </Suspense>
  )
}

function NotFoundRoute() {
  const { status, user, logout } = useAuth()

  if (status === 'loading') {
    return <RouteLoading />
  }

  if (status === 'authenticated' && user) {
    return (
      <Layout
        sidebarItems={navItemsForRole(user.role)}
        user={user}
        onLogout={logout}
        homePath={homeForRole(user.role)}
      >
        <NotFoundPage />
      </Layout>
    )
  }

  return <NotFoundPage />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingRoute />} />

      <Route element={<AnonymousOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route element={<RequireRole roles={CUSTOMER_ROLES} />}>
            <Route path="/wallet" element={<WalletPage />} />
            <Route path="/pay" element={<PayPage />} />
            <Route path="/payments" element={<PaymentsPage />} />
            <Route
              path="/payments/:reference"
              element={<PaymentDetailPage />}
            />
          </Route>

          <Route element={<RequireRole roles={['customer']} />}>
            <Route
              path="/refunds"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <RefundsPage />
                </Suspense>
              }
            />
            <Route
              path="/notifications"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <NotificationsPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<RequireRole roles={['agent']} />}>
            <Route
              path="/customers"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AgentCustomersPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<RequireRole roles={['support']} />}>
            <Route
              path="/support"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportPage />
                </Suspense>
              }
            />
            <Route
              path="/support/users"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportUsersPage />
                </Suspense>
              }
            />
            <Route
              path="/support/payments"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportPaymentsPage />
                </Suspense>
              }
            />
            <Route
              path="/support/refunds"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportRefundsPage />
                </Suspense>
              }
            />
            <Route
              path="/support/reconciliation"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportReconciliationPage />
                </Suspense>
              }
            />
          </Route>

          <Route element={<RequireRole roles={['admin']} />}>
            <Route
              path="/admin"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminPage />
                </Suspense>
              }
            />
            <Route
              path="/admin/users"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminUsersPage />
                </Suspense>
              }
            />
            <Route
              path="/admin/promotions"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminPromotionsPage />
                </Suspense>
              }
            />
            <Route
              path="/admin/settings"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminSettingsPage />
                </Suspense>
              }
            />
            <Route
              path="/admin/reconciliation"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminReconciliationPage />
                </Suspense>
              }
            />
            <Route
              path="/admin/audit-log"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <AdminAuditLogPage />
                </Suspense>
              }
            />
          </Route>

          <Route path="/design" element={<DesignPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundRoute />} />
    </Routes>
  )
}
