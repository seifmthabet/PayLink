import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../i18n/en'
import { ok } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const fees = en.pages.admin.fees
const underDevelopment = en.common.underDevelopment

function requests(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls
    .map(([input]) => input)
    .filter((input): input is Request => input instanceof Request)
}

describe('AdminPage', () => {
  it('shows billers and daily totals as under development and keeps fee rules', async () => {
    await authenticateAs('admin@example.com')
    renderApp(['/admin'])

    expect(
      await screen.findByRole('heading', {
        name: en.pages.admin.billers.title,
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: en.pages.admin.totals.title }),
    ).toBeInTheDocument()
    expect(screen.getAllByText(underDevelopment.badge).length).toBeGreaterThanOrEqual(1)
    expect(
      await screen.findByLabelText(`${fees.fixedFee} (ELECTROCO prepaid)`),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: en.pages.admin.billers.createBiller }),
    ).not.toBeInTheDocument()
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
  })
})
