import { Tag } from '../../components/Tag'
import { paymentStatusView } from './status'

interface PaymentStatusTagProps {
  status: string | undefined
}

export function PaymentStatusTag({ status }: PaymentStatusTagProps) {
  const view = paymentStatusView(status)
  return <Tag tone={view.tone}>{view.label}</Tag>
}
