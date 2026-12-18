import { Card } from './Card'
import { en } from '../i18n/en'
import './UnderDevelopment.css'

interface UnderDevelopmentProps {
  title?: string
  description?: string
  embedded?: boolean
}

export function UnderDevelopment({
  title = en.common.underDevelopment.title,
  description = en.common.underDevelopment.description,
  embedded = false,
}: UnderDevelopmentProps) {
  const content = (
    <div className="under-development__body" role="status">
      <span className="under-development__badge">
        {en.common.underDevelopment.badge}
      </span>
      <h2 className="under-development__title">{title}</h2>
      <p className="under-development__description">{description}</p>
    </div>
  )

  if (embedded) {
    return <div className="under-development under-development--embedded">{content}</div>
  }

  return (
    <Card variant="elevated" className="under-development">
      {content}
    </Card>
  )
}
