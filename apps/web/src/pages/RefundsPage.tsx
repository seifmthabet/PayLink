import { UnderDevelopment } from '../components/UnderDevelopment'
import { PageTitle } from '../components/PageTitle'
import { en } from '../i18n/en'

const strings = en.pages.refunds

export function RefundsPage() {
  return (
    <>
      <PageTitle title={strings.title} description={strings.description} />
      <UnderDevelopment title={strings.title} />
    </>
  )
}
