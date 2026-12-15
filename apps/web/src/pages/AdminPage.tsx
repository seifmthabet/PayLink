import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AdminBillers } from '../features/admin/AdminBillers'
import { DailyTotals } from '../features/admin/DailyTotals'
import { FeeRules } from '../features/admin/FeeRules'
import '../features/admin/admin.css'

const strings = en.pages.admin

export function AdminPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <div className="admin-stack">
        <DailyTotals />
        <AdminBillers />
        <FeeRules />
      </div>
    </>
  )
}
