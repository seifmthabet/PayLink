import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { AdminPage } from './pages/AdminPage'
import { DesignPage } from './pages/DesignPage'
import { PayPage } from './pages/PayPage'
import { PaymentDetailPage } from './pages/PaymentDetailPage'
import { PaymentsPage } from './pages/PaymentsPage'
import { SupportPage } from './pages/SupportPage'
import { WalletPage } from './features/wallet/WalletPage'
import { LoginPage } from './features/auth/LoginPage'
import { RegisterPage } from './features/auth/RegisterPage'
import { AnonymousOnly, RequireAuth, RequireRole } from './features/auth/guards'
import { CUSTOMER_ROLES, homeForRole } from './features/auth/roles'
import { useAuth } from './features/auth/useAuth'

function RoleHome() {
  const { user } = useAuth()
  return <Navigate to={homeForRole(user?.role)} replace />
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AnonymousOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<RoleHome />} />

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
            <Route path="/support" element={<SupportPage />} />
          </Route>

          <Route element={<RequireRole roles={['admin']} />}>
            <Route path="/admin" element={<AdminPage />} />
          </Route>

          <Route path="/design" element={<DesignPage />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
