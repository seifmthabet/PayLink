import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'
import { SupportNav } from '../features/support/SupportNav'
import { SupportUsersSection } from '../features/support/SupportUsersSection'
import '../features/support/support.css'

const strings = en.pages.support

export function SupportUsersPage() {
  return (
    <>
      <PageTitle
        title={strings.users.title}
        description={strings.users.description}
      />
      <SupportNav />
      <SupportUsersSection />
    </>
  )
}
