import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminNav } from '../features/admin/AdminNav'
import { AdminReconciliationSection } from '../features/admin/AdminReconciliationSection'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminReconciliationPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <AdminReconciliationSection />
    </>
  )
}
