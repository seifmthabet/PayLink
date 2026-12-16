import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminNav } from '../features/admin/AdminNav'
import { AdminUsersSection } from '../features/admin/AdminUsersSection'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminUsersPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <AdminUsersSection />
    </>
  )
}
