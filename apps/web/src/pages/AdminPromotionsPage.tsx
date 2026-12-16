import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminNav } from '../features/admin/AdminNav'
import { AdminPromotionsSection } from '../features/admin/AdminPromotionsSection'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminPromotionsPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <AdminPromotionsSection />
    </>
  )
}
