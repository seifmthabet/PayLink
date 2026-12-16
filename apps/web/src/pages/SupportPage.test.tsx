import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { db } from '../mocks/db'
import { ok } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.support

describe('SupportPage', () => {
  it('finds a payment and shows SupportPaymentDetail fields including ledger, outbox events, and notifications', async () => {
    const user = userEvent.setup()
    server.use(
      http.get('*/v1/support/payments/:reference', ({ request, params }) =>
        ok(request, {
          id: '11111111-1111-4111-8111-111111111111',
          reference: String(params.reference),
          status: 'COMPLETED',
          initiatedBy: 'agent',
          amount: '210.00',
          fee: '5.00',
          commission: '2.00',
          total: '215.00',
          currency: 'EGP',
          customerId: '11111111-1111-4111-8111-111111111111',
          agentId: '22222222-2222-4222-8222-222222222222',
          agentWalletId: '22222222-aaaa-4aaa-8aaa-222222222222',
          biller: {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            code: 'ELECTROCO',
            name: 'ElectroCo',
            isActive: true,
          },
          service: {
            id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
            name: 'Prepaid meter',
            isActive: true,
          },
          createdAt: '2026-01-05T10:00:00.000Z',
          updatedAt: '2026-01-05T10:01:00.000Z',
          history: [
            {
              id: null,
              toStatus: 'INITIATED',
              event: 'PAYMENT_CREATED',
              occurredAt: '2026-01-05T10:00:00.000Z',
              note: null,
              actorId: null,
              metadata: {},
              persisted: false,
            },
          ],
          ledgerEntries: [
            {
              id: 'ledger-1',
              walletType: 'CUSTOMER',
              entryType: 'PAYMENT_DEBIT',
              bucket: 'AVAILABLE',
              amount: '215.00',
              direction: 'debit',
              currency: 'EGP',
              createdAt: '2026-01-05T10:00:00.000Z',
            },
          ],
          notifications: [
            {
              id: 'notif-1',
              type: 'sms',
              title: 'Payment update',
              status: 'sent',
              createdAt: '2026-01-05T10:00:00.000Z',
            },
            {
              id: 'notif-2',
              type: 'email',
              title: 'Receipt',
              status: 'undelivered',
              createdAt: '2026-01-05T10:01:00.000Z',
            },
          ],
          eventPublications: [
            {
              id: 'evt-1',
              eventType: 'payment.completed',
              status: 'published',
              attempts: 1,
              createdAt: '2026-01-05T10:01:00.000Z',
            },
          ],
        }),
      ),
    )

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
    expect(
      screen.getByText('22222222-aaaa-4aaa-8aaa-222222222222'),
    ).toBeInTheDocument()
    expect(screen.getByText('payment.completed')).toBeInTheDocument()
    expect(screen.getByText('Published')).toBeInTheDocument()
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

  it('surfaces requestId and validation errors on account actions failure', async () => {
    const user = userEvent.setup()
    server.use(
      http.post('*/v1/support/users/:id/block', () =>
        HttpResponse.json(
          {
            code: 'VALIDATION_ERROR',
            message: 'Reason rejected.',
            requestId: 'req-support-422',
            errors: [{ field: 'reason', message: 'Provide more detail.' }],
          },
          { status: 422 },
        ),
      ),
    )

    await authenticateAs('support@example.com')
    renderApp(['/support'])

    await user.type(
      await screen.findByLabelText(strings.userIdLabel),
      '11111111-1111-4111-8111-111111111111',
    )
    await user.type(screen.getByLabelText(strings.reasonLabel), 'Review')
    await user.click(screen.getByRole('button', { name: strings.block }))
    await user.click(
      screen.getByRole('button', { name: strings.confirmBlockButton }),
    )

    expect(
      await screen.findByText(/req-support-422/),
    ).toBeInTheDocument()
    expect(screen.getByText('Provide more detail.')).toBeInTheDocument()
  })

  it('auto-loads a payment from the reference query param and shows support navigation without admin sections', async () => {
    await authenticateAs('support@example.com')
    renderApp(['/support?reference=PL-2026-00000042'])

    expect(
      await screen.findByRole('heading', {
        name: /Payment PL-2026-00000042/,
      }),
    ).toBeInTheDocument()

    const supportNav = screen.getByRole('navigation', {
      name: strings.sectionsLabel,
    })
    expect(supportNav).toHaveTextContent(strings.sections.users)
    expect(supportNav).toHaveTextContent(strings.sections.payments)
    expect(supportNav).toHaveTextContent(strings.sections.refunds)
    expect(supportNav).toHaveTextContent(strings.sections.reconciliation)
    expect(supportNav).not.toHaveTextContent(en.nav.admin)
  })
})
