import { UnderDevelopment } from '../../components/UnderDevelopment'
import { en } from '../../i18n/en'

const copy = en.pages.support.payments

export function SupportPaymentsSection() {
  return <UnderDevelopment title={copy.title} description={copy.description} />
}
