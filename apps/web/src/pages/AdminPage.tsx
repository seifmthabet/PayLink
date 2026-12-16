import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminBillers } from '../features/admin/AdminBillers'
import { AdminNav } from '../features/admin/AdminNav'
import { DailyTotals } from '../features/admin/DailyTotals'
import { FeeRules } from '../features/admin/FeeRules'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <AdminNav />
      <div className="admin-stack">
        <DailyTotals />
        <AdminBillers />
        <FeeRules />
      </div>
    </>
  )
}
