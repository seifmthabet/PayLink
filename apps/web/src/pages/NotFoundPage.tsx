import { Link } from 'react-router-dom'
import { EmptyState } from '../components/EmptyState'
import { SearchIcon } from '../components/Icons'
import { PageTitle } from '../components/PageTitle'
import { homeForRole } from '../features/auth/roles'
import { useAuth } from '../features/auth/useAuth'
import { en } from '../i18n/en'

const strings = en.pages.notFound

export function NotFoundPage() {
  const { status, user } = useAuth()
  const authenticated = status === 'authenticated' && user !== null

  return (
    <div className={authenticated ? undefined : 'page-narrow'}>
      <PageTitle title={strings.title} description={strings.description} />
      <EmptyState
        icon={<SearchIcon size={20} />}
        title={strings.title}
        description={strings.description}
        action={
          authenticated ? (
            <Link className="btn btn--primary" to={homeForRole(user?.role)}>
              {strings.backHome}
            </Link>
          ) : (
            <div className="page-actions">
              <Link className="btn btn--primary" to="/">
                {strings.backLanding}
              </Link>
              <Link className="btn btn--secondary" to="/login">
                {strings.login}
              </Link>
            </div>
          )
        }
      />
    </div>
  )
}
