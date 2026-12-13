import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'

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
    expect(screen.getByText(billers.disabled)).toBeInTheDocument()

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
        request.method === 'PATCH' &&
        new URL(request.url).pathname ===
          '/v1/admin/billers/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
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
})
