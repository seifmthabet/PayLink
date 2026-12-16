import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminNav } from '../features/admin/AdminNav'
import { AdminSettingsSection } from '../features/admin/AdminSettingsSection'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminSettingsPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <AdminSettingsSection />
    </>
  )
}
