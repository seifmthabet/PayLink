import type { TagTone } from '../../components/Tag'
import { en } from '../../i18n/en'
import type { NotificationChannel, NotificationStatus } from './api'

const strings = en.pages.notifications

export interface NotificationStatusView {
  label: string
  tone: TagTone
}

export function notificationStatusView(
  status: NotificationStatus | string | undefined,
): NotificationStatusView {
  switch (status) {
    case 'sent':
      return { label: strings.status.sent, tone: 'green' }
    case 'pending':
      return { label: strings.status.pending, tone: 'yellow' }
    case 'undelivered':
      return { label: strings.status.undelivered, tone: 'red' }
    case 'failed':
    default:
      return { label: strings.status.failed, tone: 'red' }
  }
}

export function notificationChannelLabel(
  channel: NotificationChannel | string | undefined,
): string {
  switch (channel) {
    case 'sms':
      return strings.channels.sms
    case 'email':
      return strings.channels.email
    case 'push':
      return strings.channels.push
    default:
      return channel ? channel.toUpperCase() : ''
  }
}
