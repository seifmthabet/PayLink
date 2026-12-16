import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { AccountActions } from '../features/support/AccountActions'
import { SupportNav } from '../features/support/SupportNav'
import { SupportSearch } from '../features/support/SupportSearch'
import '../features/support/support.css'

const strings = en.pages.support

export function SupportPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <SupportNav />
      <div className="support-layout">
        <SupportSearch />
        <AccountActions />
      </div>
    </>
  )
}
