import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { db } from '../mocks/db'
import { ok, pageOf } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.support
const CUSTOMER_ID = '11111111-1111-4111-8111-111111111111'

describe('Support console screens', () => {
  describe('SupportUsersPage (/support/users)', () => {
    it('validates query length, masks customer phone numbers, paginates, and blocks/unblocks with dialog confirmation', async () => {
      const user = userEvent.setup()
      await authenticateAs('support@example.com')
      renderApp(['/support/users'])

      expect(
        await screen.findByRole('heading', { name: strings.users.title }),
      ).toBeInTheDocument()
      expect(screen.getByText(strings.users.promptTitle)).toBeInTheDocument()

      const queryInput = screen.getByLabelText(strings.users.queryLabel)
      await user.type(queryInput, 'ab')
      await user.click(
        screen.getByRole('button', { name: strings.users.searchButton }),
      )
      expect(
        screen.getByText(strings.users.queryTooShort),
      ).toBeInTheDocument()

      await user.clear(queryInput)
      await user.type(queryInput, 'Mona')
      await user.click(
        screen.getByRole('button', { name: strings.users.searchButton }),
      )

      const table = await screen.findByRole('table', {
        name: strings.users.tableLabel,
      })
      expect(within(table).getByText('Mona Hassan')).toBeInTheDocument()
      expect(within(table).getByText('•••••678')).toBeInTheDocument()
      expect(within(table).queryByText('+201012345678')).not.toBeInTheDocument()

      // Block action requires confirmation dialog and 3-500 char reason
      await user.click(
        within(table).getByRole('button', { name: strings.users.blockAction }),
      )
      const blockDialog = await screen.findByRole('dialog', {
        name: strings.users.blockDialogTitle,
      })
      expect(
        within(blockDialog).queryByText('+201012345678'),
      ).not.toBeInTheDocument()

      await user.click(
        within(blockDialog).getByRole('button', {
          name: strings.confirmBlockButton,
        }),
      )
      expect(
        within(blockDialog).getByText(strings.users.reasonLengthError),
      ).toBeInTheDocument()

      await user.type(
        within(blockDialog).getByLabelText(strings.reasonLabel),
        'Suspicious account activity',
      )
      await user.click(
        within(blockDialog).getByRole('button', {
          name: strings.confirmBlockButton,
        }),
      )

      expect(
        await screen.findByText(/Mona Hassan \(•••••678\) is now blocked\./),
      ).toBeInTheDocument()

      // Unblock dialog confirmation
      await user.click(
        await within(table).findByRole('button', {
          name: strings.users.unblockAction,
        }),
      )
      const unblockDialog = await screen.findByRole('dialog', {
        name: strings.users.unblockDialogTitle,
      })
      await user.click(
        within(unblockDialog).getByRole('button', {
          name: strings.confirmUnblockButton,
        }),
      )

      expect(
        await screen.findByText(
          /Mona Hassan \(•••••678\) is active again\./,
        ),
      ).toBeInTheDocument()
    })

    it('paginates support user search results and recovers from API errors', async () => {
      const user = userEvent.setup()
      let calls = 0
      const manyUsers = Array.from({ length: 22 }, (_, index) => ({
        id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
        name: `Support User ${index + 1}`,
        email: `user${index + 1}@example.com`,
        phone: `+201000000${String(index + 10).slice(-3)}`,
        role: 'customer' as const,
        verificationLevel: 'basic' as const,
        status: 'active' as const,
        createdAt: '2026-01-05T10:00:00.000Z',
      }))

      server.use(
        http.get('*/v1/support/users', ({ request }) => {
          calls += 1
          if (calls <= 2) {
            return HttpResponse.json(
              {
                code: 'INTERNAL_ERROR',
                message: 'Search error',
                requestId: 'req-users-500',
              },
              { status: 500 },
            )
          }
          return ok(request, pageOf(request, manyUsers))
        }),
      )

      await authenticateAs('support@example.com')
      renderApp(['/support/users?q=User'])

      expect(
        await screen.findByText(en.errors.server, {}, { timeout: 3_000 }),
      ).toBeInTheDocument()
      expect(screen.getByText(/req-users-500/)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: en.common.retry }))
      expect(await screen.findByText('Support User 1')).toBeInTheDocument()

      await user.click(
        screen.getByRole('button', { name: en.components.pagination.next }),
      )
      expect(await screen.findByText('Support User 21')).toBeInTheDocument()
      expect(screen.getByText('Page 2 of 2')).toBeInTheDocument()
    })
  })

  describe('SupportPaymentsPage (/support/payments)', () => {
    it('filters payments by customerId UUID, status, and date range, paginates, and validates filters', async () => {
      const user = userEvent.setup()
      const seenQueries: string[] = []

      server.use(
        http.get('*/v1/support/payments', ({ request }) => {
          const params = new URL(request.url).searchParams
          seenQueries.push(params.toString())
          const rows = Array.from({ length: 21 }, (_, index) => ({
            id: `pay-${index}`,
            reference: `PL-2026-${String(index + 100).padStart(8, '0')}`,
            customerId: CUSTOMER_ID,
            billerCode: 'ELECTROCO',
            serviceCode: 'prepaid',
            amount: '100.00',
            fee: '5.00',
            total: '105.00',
            currency: 'EGP',
            status: 'COMPLETED' as const,
            createdAt: '2026-01-07T12:00:00.000Z',
          }))
          return ok(request, pageOf(request, rows))
        }),
      )

      await authenticateAs('support@example.com')
      renderApp(['/support/payments'])

      expect(
        await screen.findByText('PL-2026-00000100'),
      ).toBeInTheDocument()

      // Invalid UUID check
      const customerInput = screen.getByLabelText(
        strings.payments.customerIdLabel,
      )
      await user.type(customerInput, 'not-a-uuid')
      await user.click(
        screen.getByRole('button', { name: strings.payments.applyFilters }),
      )
      expect(
        screen.getByText(strings.payments.customerIdInvalid),
      ).toBeInTheDocument()

      // Apply valid filters
      await user.clear(customerInput)
      await user.type(customerInput, CUSTOMER_ID)
      await user.selectOptions(
        screen.getByLabelText(strings.payments.statusLabel),
        'COMPLETED',
      )
      await user.type(
        screen.getByLabelText(strings.payments.fromLabel),
        '2026-01-01',
      )
      await user.type(
        screen.getByLabelText(strings.payments.toLabel),
        '2026-01-10',
      )
      await user.click(
        screen.getByRole('button', { name: strings.payments.applyFilters }),
      )

      expect(seenQueries[seenQueries.length - 1]).toContain(
        `customerId=${CUSTOMER_ID}`,
      )
      expect(seenQueries[seenQueries.length - 1]).toContain('status=COMPLETED')
      expect(seenQueries[seenQueries.length - 1]).toContain(
        'from=2026-01-01T00%3A00%3A00.000Z',
      )
      expect(seenQueries[seenQueries.length - 1]).toContain(
        'to=2026-01-10T23%3A59%3A59.999Z',
      )

      // Paginate
      await user.click(
        screen.getByRole('button', { name: en.components.pagination.next }),
      )
      expect(
        await screen.findByText('PL-2026-00000120'),
      ).toBeInTheDocument()
      expect(
        screen.getByRole('link', { name: 'PL-2026-00000120' }),
      ).toHaveAttribute('href', '/support?reference=PL-2026-00000120')
    })

    it('renders empty and error retry states cleanly', async () => {
      const user = userEvent.setup()
      let calls = 0

      server.use(
        http.get('*/v1/support/payments', ({ request }) => {
          calls += 1
          if (calls <= 2) {
            return HttpResponse.json(
              {
                code: 'INTERNAL_ERROR',
                message: 'Payments failed',
                requestId: 'req-spay-500',
              },
              { status: 500 },
            )
          }
          return ok(request, pageOf(request, []))
        }),
      )

      await authenticateAs('support@example.com')
      renderApp(['/support/payments'])

      expect(
        await screen.findByText(en.errors.server, {}, { timeout: 3_000 }),
      ).toBeInTheDocument()
      expect(screen.getByText(/req-spay-500/)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: en.common.retry }))
      expect(
        await screen.findByText(strings.payments.emptyTitle),
      ).toBeInTheDocument()
    })
  })

  describe('SupportRefundsPage (/support/refunds)', () => {
    it('approves and rejects refund requests with required rejection reason and confirmation', async () => {
      const user = userEvent.setup()
      db.refundRequests.push(
        {
          id: '11111111-9999-4999-8999-111111111111',
          paymentReference: 'PL-2026-00000042',
          customerId: CUSTOMER_ID,
          reason: 'Duplicate prepaid charge',
          amount: '215.00',
          status: 'pending',
          reviewNotes: null,
          reviewedAt: null,
          createdAt: '2026-01-08T10:00:00.000Z',
        },
        {
          id: '22222222-9999-4999-8999-222222222222',
          paymentReference: 'PL-2026-00000043',
          customerId: CUSTOMER_ID,
          reason: 'Customer changed mind after delivery',
          amount: '305.00',
          status: 'pending',
          reviewNotes: null,
          reviewedAt: null,
          createdAt: '2026-01-08T11:00:00.000Z',
        },
      )

      await authenticateAs('support@example.com')
      renderApp(['/support/refunds'])

      const table = await screen.findByRole('table', {
        name: strings.refunds.tableLabel,
      })
      expect(
        within(table).getByText('Duplicate prepaid charge'),
      ).toBeInTheDocument()

      // Approve first refund via confirmation dialog
      const firstRow = within(table)
        .getByText('Duplicate prepaid charge')
        .closest('tr')!
      await user.click(
        within(firstRow).getByRole('button', {
          name: strings.refunds.approveAction,
        }),
      )
      const approveDialog = await screen.findByRole('dialog', {
        name: strings.refunds.approveDialogTitle,
      })
      await user.click(
        within(approveDialog).getByRole('button', {
          name: strings.refunds.confirmApprove,
        }),
      )
      expect(
        await screen.findByText(
          strings.refunds.approvedToast('PL-2026-00000042'),
        ),
      ).toBeInTheDocument()

      // Reject second refund -> requires reason 3-500 chars
      const secondRow = within(table)
        .getByText('Customer changed mind after delivery')
        .closest('tr')!
      await user.click(
        within(secondRow).getByRole('button', {
          name: strings.refunds.rejectAction,
        }),
      )
      const rejectDialog = await screen.findByRole('dialog', {
        name: strings.refunds.rejectDialogTitle,
      })
      await user.click(
        within(rejectDialog).getByRole('button', {
          name: strings.refunds.confirmReject,
        }),
      )
      expect(
        within(rejectDialog).getByText(strings.refunds.rejectReasonError),
      ).toBeInTheDocument()

      await user.type(
        within(rejectDialog).getByLabelText(strings.refunds.rejectReasonLabel),
        'Service was already fulfilled at biller',
      )
      await user.click(
        within(rejectDialog).getByRole('button', {
          name: strings.refunds.confirmReject,
        }),
      )

      expect(
        await screen.findByText(
          strings.refunds.rejectedToast('PL-2026-00000043'),
        ),
      ).toBeInTheDocument()

      // Switch filter to Rejected and verify reviewNotes appear
      await user.selectOptions(
        screen.getByLabelText(strings.refunds.statusLabel),
        'rejected',
      )
      expect(
        await screen.findByText(/Service was already fulfilled at biller/),
      ).toBeInTheDocument()
    })
  })

  describe('SupportReconciliationPage (/support/reconciliation)', () => {
    it('lists discrepancies, filters by status, and confirms reviewed and resolved transitions with notes', async () => {
      const user = userEvent.setup()
      await authenticateAs('support@example.com')
      renderApp(['/support/reconciliation'])

      const table = await screen.findByRole('table', {
        name: strings.reconciliation.tableLabel,
      })
      expect(
        within(table).getByText(
          strings.reconciliation.differenceType.amount_mismatch,
        ),
      ).toBeInTheDocument()

      // Mark first item as reviewed
      const unreviewedRow = within(table)
        .getByText('PL-2026-00000042')
        .closest('tr')!
      await user.click(
        within(unreviewedRow).getByRole('button', {
          name: strings.reconciliation.markReviewed,
        }),
      )
      const reviewDialog = await screen.findByRole('dialog', {
        name: strings.reconciliation.reviewDialogTitle,
      })
      await user.type(
        within(reviewDialog).getByLabelText(strings.reconciliation.notesLabel),
        'Verified fee delta with ElectroCo report',
      )
      await user.click(
        within(reviewDialog).getByRole('button', {
          name: strings.reconciliation.confirmReviewed,
        }),
      )

      expect(
        await screen.findByText(
          strings.reconciliation.updatedToast(
            'PL-2026-00000042',
            strings.reconciliation.status.reviewed,
          ),
        ),
      ).toBeInTheDocument()

      // Resolve it next
      const updatedRow = within(table)
        .getByText('PL-2026-00000042')
        .closest('tr')!
      await user.click(
        within(updatedRow).getByRole('button', {
          name: strings.reconciliation.markResolved,
        }),
      )
      const resolveDialog = await screen.findByRole('dialog', {
        name: strings.reconciliation.resolveDialogTitle,
      })
      await user.click(
        within(resolveDialog).getByRole('button', {
          name: strings.reconciliation.confirmResolved,
        }),
      )

      expect(
        await screen.findByText(
          strings.reconciliation.updatedToast(
            'PL-2026-00000042',
            strings.reconciliation.status.resolved,
          ),
        ),
      ).toBeInTheDocument()

      // Filter resolved
      await user.selectOptions(
        screen.getByLabelText(strings.reconciliation.statusLabel),
        'resolved',
      )
      expect(
        await screen.findByText('PL-2026-00000042'),
      ).toBeInTheDocument()
      expect(screen.queryByText('PL-2026-00000043')).not.toBeInTheDocument()
    })

    it('denies non-support users from opening support queues', async () => {
      await authenticateAs('admin@example.com')
      renderApp(['/support/reconciliation'])

      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: en.auth.deniedTitle,
        }),
      ).toBeInTheDocument()
    })
  })
})
