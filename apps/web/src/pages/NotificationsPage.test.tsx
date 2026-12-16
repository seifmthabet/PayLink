import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { ok, pageOf } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.notifications

describe('NotificationsPage', () => {
  it('displays notification channel, status, message content, and timestamps', async () => {
    server.use(
      http.get('*/v1/notifications', ({ request }) =>
        ok(request, {
          data: [
            {
              id: 'nt-1',
              type: 'sms',
              title: 'Payment confirmed',
              message: 'Payment PL-2026-00000042 succeeded.',
              status: 'sent',
              createdAt: '2026-01-07T12:30:05.000Z',
            },
            {
              id: 'nt-2',
              type: 'email',
              title: 'Receipt delivery delayed',
              message: 'Email provider retrying delivery.',
              status: 'pending',
              createdAt: '2026-01-07T12:31:00.000Z',
            },
            {
              id: 'nt-3',
              type: 'push',
              title: 'Push failed',
              message: 'Device token expired.',
              status: 'undelivered',
              createdAt: '2026-01-07T12:32:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, totalItems: 3, totalPages: 1 },
        }),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/notifications'])

    const table = await screen.findByRole('table', { name: strings.tableLabel })
    expect(within(table).getByText('Payment confirmed')).toBeInTheDocument()
    expect(
      within(table).getByText('Payment PL-2026-00000042 succeeded.'),
    ).toBeInTheDocument()
    expect(within(table).getByText(strings.channels.sms)).toBeInTheDocument()
    expect(within(table).getByText(strings.channels.email)).toBeInTheDocument()
    expect(within(table).getByText(strings.channels.push)).toBeInTheDocument()
    expect(within(table).getByText(strings.status.sent)).toBeInTheDocument()
    expect(within(table).getByText(strings.status.pending)).toBeInTheDocument()
    expect(
      within(table).getByText(strings.status.undelivered),
    ).toBeInTheDocument()
    expect(table.querySelectorAll('time')).toHaveLength(3)
  })

  it('paginates notifications using PagePagination', async () => {
    const user = userEvent.setup()
    const items = Array.from({ length: 21 }, (_, index) => ({
      id: `nt-page-${index}`,
      type: 'sms' as const,
      title: `Notice ${index + 1}`,
      message: `Notification body ${index + 1}`,
      status: 'sent' as const,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }))

    server.use(
      http.get('*/v1/notifications', ({ request }) =>
        ok(request, pageOf(request, items)),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/notifications'])

    expect(await screen.findByText('Notice 1')).toBeInTheDocument()
    expect(screen.queryByText('Notice 21')).not.toBeInTheDocument()

    await user.click(
      screen.getByRole('button', { name: en.components.pagination.next }),
    )

    expect(await screen.findByText('Notice 21')).toBeInTheDocument()
    expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
  })

  it('shows an empty state when no notifications exist', async () => {
    server.use(
      http.get('*/v1/notifications', ({ request }) =>
        ok(request, {
          data: [],
          pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 },
        }),
      ),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/notifications'])

    expect(await screen.findByText(strings.emptyTitle)).toBeInTheDocument()
    expect(screen.getByText(strings.emptyDescription)).toBeInTheDocument()
  })

  it('renders an error state with requestId and retries cleanly', async () => {
    const user = userEvent.setup()
    let calls = 0

    server.use(
      http.get('*/v1/notifications', ({ request }) => {
        calls += 1
        if (calls <= 2) {
          return HttpResponse.json(
            {
              code: 'INTERNAL_ERROR',
              message: 'Failed to load notifications',
              requestId: 'req-notif-500',
            },
            { status: 500 },
          )
        }
        return ok(request, {
          data: [
            {
              id: 'nt-recovered',
              type: 'email',
              title: 'Recovered update',
              message: 'Loaded on retry.',
              status: 'sent',
              createdAt: '2026-01-08T10:00:00.000Z',
            },
          ],
          pagination: { page: 1, limit: 20, totalItems: 1, totalPages: 1 },
        })
      }),
    )

    await authenticateAs('customer@example.com')
    renderApp(['/notifications'])

    expect(
      await screen.findByText(en.errors.server, {}, { timeout: 3_000 }),
    ).toBeInTheDocument()
    expect(screen.getByText(/req-notif-500/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: en.common.retry }))
    expect(await screen.findByText('Recovered update')).toBeInTheDocument()
    expect(calls).toBe(3)
  })

  it('denies access to non-customer roles', async () => {
    await authenticateAs('agent@example.com')
    renderApp(['/notifications'])

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: en.auth.deniedTitle,
      }),
    ).toBeInTheDocument()
  })
})
