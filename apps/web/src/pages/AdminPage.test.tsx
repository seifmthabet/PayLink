import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { ok } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const billers = en.pages.admin.billers
const fees = en.pages.admin.fees

function requests(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls
    .map(([input]) => input)
    .filter((input): input is Request => input instanceof Request)
}

describe('AdminPage', () => {
  it('disables and re-enables a biller through the admin endpoints', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    expect(await screen.findByText('ElectroCo')).toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: 'Disable ElectroCo' }),
    )
    expect(screen.getByText(billers.confirmDisable)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: billers.confirm }))

    expect(
      await screen.findByText('ElectroCo is now disabled.'),
    ).toBeInTheDocument()
    expect(
      within(screen.getByRole('table', { name: billers.title })).getByText(
        billers.disabled,
      ),
    ).toBeInTheDocument()

    const disable = requests(fetchSpy).find(
      (request) =>
        request.method === 'POST' &&
        new URL(request.url).pathname ===
          '/v1/admin/billers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/disable',
    )
    expect(disable).toBeDefined()

    await user.click(
      screen.getByRole('button', { name: 'Enable ElectroCo' }),
    )
    await user.click(screen.getByRole('button', { name: billers.confirm }))

    expect(
      await screen.findByText('ElectroCo is now enabled.'),
    ).toBeInTheDocument()

    const enable = requests(fetchSpy).find(
      (request) =>
        request.method === 'POST' &&
        new URL(request.url).pathname ===
          '/v1/admin/billers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/enable',
    )
    expect(enable).toBeDefined()
  })

  it('rejects an invalid fixed fee without calling the API', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    const input = await screen.findByLabelText(
      `${fees.fixedFee} (ELECTROCO prepaid)`,
    )
    await user.clear(input)
    await user.type(input, 'abc')

    const article = input.closest('article')
    expect(article).not.toBeNull()
    if (article) {
      await user.click(within(article).getByRole('button', { name: fees.save }))
    }

    expect(screen.getByText(fees.invalidMoney)).toBeInTheDocument()
    expect(
      requests(fetchSpy).filter(
        (request) =>
          request.method === 'PUT' &&
          new URL(request.url).pathname.startsWith('/v1/admin/fee-rules/'),
      ),
    ).toHaveLength(0)
  })

  it('saves a valid fixed fee and confirms it', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    const input = await screen.findByLabelText(
      `${fees.fixedFee} (ELECTROCO prepaid)`,
    )
    await user.clear(input)
    await user.type(input, '6.50')

    const article = input.closest('article')
    expect(article).not.toBeNull()
    if (article) {
      await user.click(within(article).getByRole('button', { name: fees.save }))
    }

    expect(await screen.findByText(fees.saved)).toBeInTheDocument()

    const put = requests(fetchSpy).find(
      (request) =>
        request.method === 'PUT' &&
        new URL(request.url).pathname ===
          '/v1/admin/fee-rules/dddddddd-1111-4111-8111-dddddddddddd',
    )
    expect(put).toBeDefined()
  })

  it('edits a percentage fee rule using string Percentage and shows tiered read-only rules', async () => {
    const user = userEvent.setup()
    let sentBody: Record<string, unknown> = {}
    let putSent = false
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    server.use(
      http.put('*/v1/admin/fee-rules/:id', async ({ request }) => {
        sentBody = (await request.clone().json()) as Record<string, unknown>
        putSent = true
        return ok(request, {
          id: 'dddddddd-2222-4222-8222-dddddddddddd',
          billerCode: 'AQUACO',
          serviceCode: 'water',
          type: 'percentage',
          percentage: String(sentBody.percentage ?? '1.5'),
          minimumFee: String(sentBody.minimumFee ?? '3.00'),
        })
      }),
    )

    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    const pctInput = await screen.findByLabelText(
      `${fees.percentage} (AQUACO water)`,
    )
    expect(pctInput).toHaveValue('1.5')

    await user.clear(pctInput)
    await user.type(pctInput, '2.25')

    const article = pctInput.closest('article')
    expect(article).not.toBeNull()
    if (article) {
      await user.click(within(article).getByRole('button', { name: fees.save }))
      expect(await within(article).findByText(fees.saved)).toBeInTheDocument()
    }

    expect(putSent).toBe(true)
    expect(sentBody).toEqual({
      type: 'percentage',
      percentage: '2.25',
      minimumFee: '3.00',
    })
    expect(typeof sentBody.percentage).toBe('string')
    expect(screen.getByText(fees.tieredReadOnly)).toBeInTheDocument()

    // Filter admin billers via GET /v1/admin/billers?status=inactive
    await user.selectOptions(
      screen.getByLabelText(billers.statusLabel),
      'inactive',
    )
    expect(await screen.findByText(billers.empty)).toBeInTheDocument()

    const adminListCall = requests(fetchSpy).find(
      (request) =>
        request.method === 'GET' &&
        new URL(request.url).pathname === '/v1/admin/billers' &&
        new URL(request.url).searchParams.get('status') === 'inactive',
    )
    expect(adminListCall).toBeDefined()
  })

  it('loads daily totals report and biller breakdown for the selected business date', async () => {
    const user = userEvent.setup()
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    const dateInput = await screen.findByLabelText(en.pages.admin.totals.dateLabel)
    await user.clear(dateInput)
    await user.type(dateInput, '2026-01-05')

    const table = await screen.findByRole('table', {
      name: 'Daily totals by biller',
    })
    expect(await within(table).findByText('ELECTROCO')).toBeInTheDocument()
    expect(within(table).getByText('1 payments · 0 failures')).toBeInTheDocument()
  })

  it('creates and edits a biller and configures services with dynamic input fields', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    expect(await screen.findByText('ElectroCo')).toBeInTheDocument()

    // Create new biller via POST /v1/admin/billers
    await user.click(screen.getByRole('button', { name: billers.createBiller }))
    const createDialog = await screen.findByRole('dialog', {
      name: billers.createDialogTitle,
    })
    await user.click(
      within(createDialog).getByRole('button', { name: billers.saveBiller }),
    )
    expect(within(createDialog).getByText(billers.codeError)).toBeInTheDocument()

    await user.type(within(createDialog).getByLabelText(billers.codeLabel), 'GASCO')
    await user.type(within(createDialog).getByLabelText(billers.nameLabel), 'GasCo')
    await user.type(
      within(createDialog).getByLabelText(billers.descriptionLabel),
      'Natural gas utility',
    )
    await user.click(
      within(createDialog).getByRole('button', { name: billers.saveBiller }),
    )

    expect(
      await screen.findByText(billers.createdToast('GasCo')),
    ).toBeInTheDocument()
    expect(await screen.findByText('GASCO')).toBeInTheDocument()

    // Edit biller via PATCH /v1/admin/billers/:id
    await user.click(screen.getByRole('button', { name: 'Edit GasCo' }))
    const editDialog = await screen.findByRole('dialog', {
      name: billers.editDialogTitle,
    })
    const nameField = within(editDialog).getByLabelText(billers.nameLabel)
    await user.clear(nameField)
    await user.type(nameField, 'GasCo Egypt')
    await user.click(
      within(editDialog).getByRole('button', { name: billers.saveBiller }),
    )
    expect(
      await screen.findByText(billers.editedToast('GasCo Egypt')),
    ).toBeInTheDocument()

    // Manage services -> add service + configure input field
    await user.click(screen.getByRole('button', { name: 'Services GasCo Egypt' }))
    expect(
      await screen.findByText(billers.servicesPanelTitle('GasCo Egypt')),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: billers.addService }))
    const serviceDialog = await screen.findByRole('dialog', {
      name: billers.serviceDialogCreate,
    })
    await user.type(
      within(serviceDialog).getByLabelText(billers.serviceCodeLabel),
      'gas_bill',
    )
    await user.type(
      within(serviceDialog).getByLabelText(billers.serviceNameLabel),
      'Monthly gas bill',
    )
    await user.click(
      within(serviceDialog).getByRole('button', {
        name: billers.addInputField,
      }),
    )
    await user.type(
      within(serviceDialog).getByLabelText(billers.fieldNameLabel),
      'subscriberNo',
    )
    await user.type(
      within(serviceDialog).getByLabelText(billers.fieldLabelLabel),
      'Subscriber number',
    )
    await user.click(
      within(serviceDialog).getByRole('button', { name: billers.saveService }),
    )

    expect(
      await screen.findByText(billers.serviceCreatedToast('Monthly gas bill')),
    ).toBeInTheDocument()
    expect(screen.getByText(/subscriberNo \(string\*\)/)).toBeInTheDocument()

    // Ensure admin catalog endpoints were called rather than public /v1/billers
    expect(
      requests(fetchSpy).filter(
        (request) => new URL(request.url).pathname === '/v1/billers',
      ),
    ).toHaveLength(0)
  })
})
