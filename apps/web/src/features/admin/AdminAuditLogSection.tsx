import { UnderDevelopment } from '../../components/UnderDevelopment'
import { en } from '../../i18n/en'

const copy = en.pages.admin.auditLog

export function AdminAuditLogSection() {
  return <UnderDevelopment title={copy.title} description={copy.description} />
}
