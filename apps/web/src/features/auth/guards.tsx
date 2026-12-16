import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '../../components/Button'
import { PageTitle } from '../../components/PageTitle'
import { Spinner } from '../../components/Spinner'
import { en } from '../../i18n/en'
import type { UserRole } from '../../api/types'
import { homeForRole, postAuthTarget } from './roles'
import { useAuth } from './useAuth'

function SessionLoading() {
  return (
    <main className="page-narrow">
      <Spinner label={en.auth.checkingSession} />
    </main>
  )
}

export function RequireAuth() {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <SessionLoading />
  }

  if (status === 'anonymous') {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  return <Outlet />
}

export function AnonymousOnly() {
  const { status, user } = useAuth()
  const location = useLocation()

  if (status === 'loading') {
    return <SessionLoading />
  }

  if (status === 'authenticated') {
    return <Navigate to={postAuthTarget(user?.role, location.state)} replace />
  }

  return <Outlet />
}

interface RequireRoleProps {
  roles: UserRole[]
}

export function RequireRole({ roles }: RequireRoleProps) {
  const { user } = useAuth()
  const navigate = useNavigate()

  if (!user?.role || !roles.includes(user.role)) {
    return (
      <>
        <PageTitle
          title={en.auth.deniedTitle}
          description={en.auth.deniedDescription}
        />
        <div className="page-actions">
          <Button variant="ghost" onClick={() => navigate(homeForRole(user?.role))}>
            {en.auth.backToHome}
          </Button>
        </div>
      </>
    )
  }

  return <Outlet />
}
