import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { db } from '../mocks/db'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

const strings = en.pages.support

describe('SupportPage', () => {
  it('finds a payment and shows history, ledger and notifications', async () => {
    const user = userEvent.setup()
    await authenticateAs('support@example.com')
    renderApp(['/support'])

    await user.type(
      await screen.findByLabelText(strings.referenceLabel),
      'PL-2026-00000042',
    )
    await user.click(screen.getByRole('button', { name: strings.search }))

    expect(
      await screen.findByRole('heading', {
        name: /Payment PL-2026-00000042/,
      }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Paid').length).toBeGreaterThan(0)
    expect(screen.getByText(strings.historyTitle)).toBeInTheDocument()
    expect(screen.getByText('Payment created')).toBeInTheDocument()
    expect(screen.getByText('PAYMENT_DEBIT')).toBeInTheDocument()
    expect(screen.getByText('-EGP 215.00')).toBeInTheDocument()
    expect(screen.getByText('SMS')).toBeInTheDocument()
    expect(screen.getByText('Sent')).toBeInTheDocument()
    expect(screen.getByText('Undelivered')).toBeInTheDocument()
  })

  it('shows a friendly message when the reference is unknown', async () => {
    const user = userEvent.setup()
    await authenticateAs('support@example.com')
    renderApp(['/support'])

    await user.type(
      await screen.findByLabelText(strings.referenceLabel),
      'PL-2026-NOPE',
    )
    await user.click(screen.getByRole('button', { name: strings.search }))

    expect(await screen.findByText(strings.notFound)).toBeInTheDocument()
  })

  it('requires a reason, confirms inline and masks the phone in the result', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('support@example.com')
    renderApp(['/support'])

    await user.type(
      await screen.findByLabelText(strings.userIdLabel),
      '11111111-1111-4111-8111-111111111111',
    )
    await user.click(screen.getByRole('button', { name: strings.block }))

    expect(screen.getByText(strings.reasonRequired)).toBeInTheDocument()
    expect(
      fetchSpy.mock.calls
        .map(([input]) => input)
        .filter(
          (input): input is Request =>
            input instanceof Request &&
            new URL(input.url).pathname.endsWith('/block'),
        ),
    ).toHaveLength(0)

    await user.type(screen.getByLabelText(strings.reasonLabel), 'Fraud review')
    await user.click(screen.getByRole('button', { name: strings.block }))

    expect(
      screen.getByText(strings.confirmBlock('11111111-1111-4111-8111-111111111111')),
    ).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: strings.confirmBlockButton }),
    )

    expect(
      await screen.findByText(/Mona Hassan \(•••••678\) is now blocked\./),
    ).toBeInTheDocument()
    expect(
      db.accounts.find(
        (account) =>
          account.user.id === '11111111-1111-4111-8111-111111111111',
      )?.user.status,
    ).toBe('blocked')

    const blocks = fetchSpy.mock.calls
      .map(([input]) => input)
      .filter(
        (input): input is Request =>
          input instanceof Request &&
          input.method === 'POST' &&
          new URL(input.url).pathname ===
            '/v1/support/users/11111111-1111-4111-8111-111111111111/block',
      )
    expect(blocks).toHaveLength(1)
  })
})
