import { describe, expect, it } from 'vitest'
import { en } from '../../i18n/en'
import { historyEventLabel, isFinal, paymentStatusView } from './status'

const copy = en.pages.paymentDetail.status

describe('paymentStatusView', () => {
  it.each([
    ['INITIATED', copy.initiated.label, 'yellow'],
    ['FUNDS_HELD', copy.fundsHeld.label, 'yellow'],
    ['SENT_TO_BILLER', copy.sentToBiller.label, 'yellow'],
    ['UNKNOWN', copy.unknown.label, 'yellow'],
    ['COMPLETED', copy.completed.label, 'green'],
    ['FAILED', copy.failed.label, 'red'],
    ['REFUNDED', copy.refunded.label, 'gray'],
    ['REJECTED', copy.rejected.label, 'red'],
  ])('maps %s to its label and tone', (status, label, tone) => {
    const view = paymentStatusView(status)

    expect(view.label).toBe(label)
    expect(view.tone).toBe(tone)
    expect(view.explanation).toBeTruthy()
  })

  it('falls back to the unknown view for a missing or unknown status', () => {
    expect(paymentStatusView(undefined).label).toBe(copy.unknown.label)
    expect(paymentStatusView('SOMETHING_NEW').label).toBe(copy.unknown.label)
  })
})

describe('isFinal', () => {
  it('is final only when money has settled or been refused', () => {
    expect(isFinal('COMPLETED')).toBe(true)
    expect(isFinal('REJECTED')).toBe(true)
    expect(isFinal('REFUNDED')).toBe(true)
  })

  it('keeps failed and processing statuses open', () => {
    expect(isFinal('FAILED')).toBe(false)
    expect(isFinal('INITIATED')).toBe(false)
    expect(isFinal('FUNDS_HELD')).toBe(false)
    expect(isFinal('SENT_TO_BILLER')).toBe(false)
    expect(isFinal('UNKNOWN')).toBe(false)
    expect(isFinal(undefined)).toBe(false)
  })
})

describe('historyEventLabel', () => {
  it('translates known events and hides unknown ones behind a generic label', () => {
    expect(historyEventLabel('PAYMENT_CREATED')).toBe(
      en.pages.paymentDetail.events.created,
    )
    expect(historyEventLabel('BILLER_CONFIRMED')).toBe(
      en.pages.paymentDetail.events.confirmed,
    )
    expect(historyEventLabel('SOMETHING_ELSE')).toBe(
      en.pages.paymentDetail.events.updated,
    )
  })
})
