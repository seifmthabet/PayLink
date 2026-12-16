import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { ok } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.agent
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'

describe('AgentCustomersPage', () => {
  it('looks up by identifier or phone number, displays only masked phone, verification, and status', async () => {
    const user = userEvent.setup()
    await authenticateAs('agent@example.com')
    renderApp(['/customers'])

    expect(
      await screen.findByRole('heading', { name: strings.customersTitle }),
    ).toBeInTheDocument()

    const input = screen.getByLabelText(strings.identifierLabel)
    await user.type(input, 'ab')
    await user.click(screen.getByRole('button', { name: strings.search }))
    expect(screen.getByText(strings.lookupTooShort)).toBeInTheDocument()

    // Exact identifier match
    await user.clear(input)
    await user.type(input, 'CUST-1001')
    await user.click(screen.getByRole('button', { name: strings.search }))

    expect(await screen.findByText('Mona Hassan')).toBeInTheDocument()
    expect(screen.getByText('•••••678')).toBeInTheDocument()
    expect(screen.queryByText('+201012345678')).not.toBeInTheDocument()
    expect(
      screen.getByText(
        `${strings.verificationLabel}: ${strings.verificationLevel.basic}`,
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(`${strings.statusLabel}: ${strings.accountStatus.active}`),
    ).toBeInTheDocument()

    // Select customer -> reveals workflow links and pre-fills agent cash top-up
    await user.click(
      screen.getByRole('button', { name: strings.selectCustomer }),
    )
    expect(screen.getByText(strings.selectedBadge)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: strings.payOnBehalfCta }),
    ).toHaveAttribute('href', '/pay')

    await user.click(
      screen.getByRole('link', { name: strings.topUpCashCta }),
    )

    expect(
      await screen.findByRole('heading', { name: en.pages.wallet.topUpTitle }),
    ).toBeInTheDocument()
    expect(
      screen.getByLabelText(en.pages.wallet.customerId),
    ).toHaveValue(CUSTOMER_ID)
    expect(screen.getByText('•••••678')).toBeInTheDocument()
    expect(screen.queryByText('+201012345678')).not.toBeInTheDocument()
  })

  it('supports phone number search and shows verified + blocked warnings with 404/error handling', async () => {
    const user = userEvent.setup()

    server.use(
      http.get('*/v1/agent/customers/lookup', ({ request }) => {
        const identifier =
          new URL(request.url).searchParams.get('identifier') ?? ''
        if (identifier === '+201099998888') {
          return ok(request, {
            id: '55555555-5555-4555-8555-555555555555',
            name: 'Heba Tariq',
            maskedPhone: '•••••888',
            verificationLevel: 'verified',
            status: 'blocked',
          })
        }
        if (identifier === 'ERROR-500') {
          return HttpResponse.json(
            {
              code: 'INTERNAL_ERROR',
              message: 'Lookup unavailable',
              requestId: 'req-lookup-500',
            },
            { status: 500 },
          )
        }
        return HttpResponse.json(
          {
            code: 'RESOURCE_NOT_FOUND',
            message: 'Customer not found.',
            requestId: 'req-lookup-404',
          },
          { status: 404 },
        )
      }),
    )

    await authenticateAs('agent@example.com')
    renderApp(['/customers'])

    const input = await screen.findByLabelText(strings.identifierLabel)
    await user.type(input, '+201099998888')
    await user.click(screen.getByRole('button', { name: strings.search }))

    expect(await screen.findByText('Heba Tariq')).toBeInTheDocument()
    expect(screen.getByText('•••••888')).toBeInTheDocument()
    expect(
      screen.getByText(
        `${strings.verificationLabel}: ${strings.verificationLevel.verified}`,
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        `${strings.statusLabel}: ${strings.accountStatus.blocked}`,
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(strings.blockedWarningTitle),
    ).toBeInTheDocument()

    // Not found customer
    await user.clear(input)
    await user.type(input, 'UNKNOWN-999')
    await user.click(screen.getByRole('button', { name: strings.search }))
    expect(await screen.findByText(strings.notFound)).toBeInTheDocument()
    expect(screen.getByText(/req-lookup-404/)).toBeInTheDocument()

    // Server error
    await user.clear(input)
    await user.type(input, 'ERROR-500')
    await user.click(screen.getByRole('button', { name: strings.search }))
    expect(await screen.findByText(en.errors.server)).toBeInTheDocument()
    expect(screen.getByText(/req-lookup-500/)).toBeInTheDocument()
  })
})
