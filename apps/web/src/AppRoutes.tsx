import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { Spinner } from './components/Spinner'
import { DesignPage } from './pages/DesignPage'
import { PayPage } from './pages/PayPage'
import { PaymentDetailPage } from './pages/PaymentDetailPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { WalletPage } from './features/wallet/WalletPage'
import { LoginPage } from './features/auth/LoginPage'
import { RegisterPage } from './features/auth/RegisterPage'
import { AnonymousOnly, RequireAuth, RequireRole } from './features/auth/guards'
import { CUSTOMER_ROLES, homeForRole } from './features/auth/roles'
import { useAuth } from './features/auth/useAuth'

const LandingPage = lazy(() =>
  import('./features/landing/LandingPage').then((module) => ({
    default: module.LandingPage,
  })),
)

const SupportPage = lazy(() =>
  import('./pages/SupportPage').then((module) => ({
    default: module.SupportPage,
  })),
)

const AdminPage = lazy(() =>
  import('./pages/AdminPage').then((module) => ({
    default: module.AdminPage,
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

          <Route element={<RequireRole roles={['support']} />}>
            <Route
              path="/support"
              element={
                <Suspense fallback={<RouteLoading />}>
                  <SupportPage />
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
          </Route>

          <Route path="/design" element={<DesignPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
