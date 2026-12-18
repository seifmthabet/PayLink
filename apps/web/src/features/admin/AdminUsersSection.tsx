import { UnderDevelopment } from '../../components/UnderDevelopment'
import { en } from '../../i18n/en'

const copy = en.pages.admin.users

export function AdminUsersSection() {
  return <UnderDevelopment title={copy.title} description={copy.description} />
}
