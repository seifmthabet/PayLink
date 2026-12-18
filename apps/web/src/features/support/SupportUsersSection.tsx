import { UnderDevelopment } from '../../components/UnderDevelopment'
import { en } from '../../i18n/en'

const copy = en.pages.support.users

export function SupportUsersSection() {
  return <UnderDevelopment title={copy.title} description={copy.description} />
}
