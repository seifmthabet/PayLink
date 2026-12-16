import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminAuditLogSection } from '../features/admin/AdminAuditLogSection'
import { AdminNav } from '../features/admin/AdminNav'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminAuditLogPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <AdminAuditLogSection />
    </>
  )
}
