import type { TagTone } from '../../components/Tag'
import { en } from '../../i18n/en'
import type { RefundStatus } from './api'

export interface RefundStatusView {
  label: string
  tone: TagTone
}

const strings = en.pages.refunds.status

export function refundStatusView(
  status: RefundStatus | string | undefined,
): RefundStatusView {
  switch (status) {
    case 'approved':
      return { label: strings.approved, tone: 'green' }
    case 'rejected':
      return { label: strings.rejected, tone: 'red' }
    case 'pending':
    default:
      return { label: strings.pending, tone: 'yellow' }
  }
}
