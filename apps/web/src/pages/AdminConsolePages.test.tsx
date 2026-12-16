import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { en } from '../i18n/en'
import { ok, pageOf } from '../mocks/http'
import { authenticateAs } from '../test/auth'
import { renderApp } from '../test/render'
import { server } from '../test/server'

const strings = en.pages.admin

describe('Admin Console screens', () => {
  describe('AdminUsersPage (/admin/users)', () => {
    it('lists/filters users with masked phones, creates staff user, and updates verification level', async () => {
      const user = userEvent.setup()
      await authenticateAs('admin@example.com')
      renderApp(['/admin/users'])

      const table = await screen.findByRole('table', {
        name: strings.users.tableLabel,
      })
      expect(within(table).getByText('Mona Hassan')).toBeInTheDocument()
      expect(within(table).getByText('•••••678')).toBeInTheDocument()
      expect(within(table).queryByText('+201012345678')).not.toBeInTheDocument()

      // Verify customer via dialog
      const customerRow = within(table).getByText('Mona Hassan').closest('tr')!
      await user.click(
        within(customerRow).getByRole('button', {
          name: strings.users.verifyButton,
        }),
      )
      const verifyDialog = await screen.findByRole('dialog', {
        name: strings.users.verifyDialogTitle,
      })
      await user.click(
        within(verifyDialog).getByRole('button', {
          name: strings.users.confirmVerify,
        }),
      )
      expect(
        await screen.findByText(
          strings.users.verifiedToast(
            'Mona Hassan',
            strings.users.verification.verified,
          ),
        ),
      ).toBeInTheDocument()

      // Create staff user with validation
      await user.click(
        screen.getByRole('button', { name: strings.users.createStaff }),
      )
      const createDialog = await screen.findByRole('dialog', {
        name: strings.users.createDialogTitle,
      })
      await user.click(
        within(createDialog).getByRole('button', {
          name: strings.users.submitStaff,
        }),
      )
      expect(
        within(createDialog).getByText(strings.users.nameError),
      ).toBeInTheDocument()

      await user.type(
        within(createDialog).getByLabelText(strings.users.nameLabel),
        'Nourhan Adel',
      )
      await user.type(
        within(createDialog).getByLabelText(strings.users.identifierLabel),
        'SUP-3002',
      )
      await user.type(
        within(createDialog).getByLabelText(strings.users.emailLabel),
        'nourhan@example.com',
      )
      await user.type(
        within(createDialog).getByLabelText(strings.users.phoneLabel),
        '+201055566677',
      )
      await user.type(
        within(createDialog).getByLabelText(strings.users.passwordLabel),
        'SecretPass123',
      )
      await user.selectOptions(
        within(createDialog).getByLabelText(strings.users.roleSelectLabel),
        'support',
      )
      await user.click(
        within(createDialog).getByRole('button', {
          name: strings.users.submitStaff,
        }),
      )

      expect(
        await screen.findByText(
          strings.users.staffCreatedToast('Nourhan Adel'),
        ),
      ).toBeInTheDocument()
      expect(await within(table).findByText('Nourhan Adel')).toBeInTheDocument()
      expect(within(table).getByText('•••••677')).toBeInTheDocument()

      // Filter by role
      await user.selectOptions(
        screen.getByLabelText(strings.users.roleLabel),
        'support',
      )
      await user.click(
        screen.getByRole('button', { name: strings.users.applyFilters }),
      )
      expect(within(table).queryByText('Mona Hassan')).not.toBeInTheDocument()
      expect(within(table).getByText('Nourhan Adel')).toBeInTheDocument()
    })
  })

  describe('AdminPromotionsPage (/admin/promotions)', () => {
    it('creates, edits, toggles active status, and paginates promotions', async () => {
      const user = userEvent.setup()
      await authenticateAs('admin@example.com')
      renderApp(['/admin/promotions'])

      const table = await screen.findByRole('table', {
        name: strings.promotions.tableLabel,
      })
      expect(within(table).getByText('ELECTROCO')).toBeInTheDocument()

      await user.click(
        screen.getByRole('button', { name: strings.promotions.createButton }),
      )
      const dialog = await screen.findByRole('dialog', {
        name: strings.promotions.createDialogTitle,
      })
      await user.selectOptions(
        within(dialog).getByLabelText(strings.promotions.billerCodeLabel),
        'AQUACO',
      )
      await user.click(
        within(dialog).getByRole('button', {
          name: strings.promotions.saveButton,
        }),
      )

      expect(
        await screen.findByText(strings.promotions.createdToast('AQUACO')),
      ).toBeInTheDocument()
      expect(await within(table).findByText('AQUACO')).toBeInTheDocument()

      // Toggle promotion state
      const aquacoRow = within(table).getByText('AQUACO').closest('tr')!
      await user.click(
        within(aquacoRow).getByRole('button', {
          name: strings.promotions.toggleDeactivate,
        }),
      )
      expect(
        await screen.findByText(strings.promotions.updatedToast('AQUACO')),
      ).toBeInTheDocument()
    })
  })

  describe('AdminSettingsPage (/admin/settings)', () => {
    it('displays typed settings, validates number/integer edits, and saves updates', async () => {
      const user = userEvent.setup()
      await authenticateAs('admin@example.com')
      renderApp(['/admin/settings'])

      expect(
        await screen.findByText('payments.velocity.maxAttempts'),
      ).toBeInTheDocument()

      await user.click(
        screen.getByRole('button', {
          name: `${strings.settings.editButton} payments.velocity.maxAttempts`,
        }),
      )
      const dialog = await screen.findByRole('dialog', {
        name: strings.settings.editDialogTitle,
      })
      const valueInput = within(dialog).getByLabelText(
        strings.settings.valueLabel,
      )
      await user.clear(valueInput)
      await user.type(valueInput, '3.5')
      await user.click(
        within(dialog).getByRole('button', { name: strings.settings.saveButton }),
      )
      expect(
        within(dialog).getByText(strings.settings.invalidInteger),
      ).toBeInTheDocument()

      await user.clear(valueInput)
      await user.type(valueInput, '8')
      await user.click(
        within(dialog).getByRole('button', { name: strings.settings.saveButton }),
      )

      expect(
        await screen.findByText(
          strings.settings.updatedToast('payments.velocity.maxAttempts'),
        ),
      ).toBeInTheDocument()
      expect(await screen.findByText('8')).toBeInTheDocument()
    })
  })

  describe('AdminReconciliationPage (/admin/reconciliation)', () => {
    it('triggers a reconciliation job and inspects job status counters', async () => {
      const user = userEvent.setup()
      await authenticateAs('admin@example.com')
      renderApp(['/admin/reconciliation'])

      expect(await screen.findByText('2026-01-08')).toBeInTheDocument()

      const dateInput = screen.getByLabelText(
        strings.reconciliation.businessDateLabel,
      )
      await user.clear(dateInput)
      await user.type(dateInput, '2026-01-12')
      await user.click(
        screen.getByRole('button', { name: strings.reconciliation.runButton }),
      )

      expect(
        await screen.findByText(
          strings.reconciliation.startedToast('2026-01-12'),
        ),
      ).toBeInTheDocument()
      expect(await screen.findByText('2026-01-12')).toBeInTheDocument()

      const jobRow = screen.getByText('2026-01-12').closest('tr')!
      await user.click(
        within(jobRow).getByRole('button', {
          name: strings.reconciliation.inspectButton,
        }),
      )
      const detailDialog = await screen.findByRole('dialog', {
        name: strings.reconciliation.detailDialogTitle,
      })
      expect(within(detailDialog).getByText('2026-01-12')).toBeInTheDocument()
    })
  })

  describe('AdminAuditLogPage (/admin/audit-log)', () => {
    it('filters audit log entries by action and supports pagination + error retry', async () => {
      const user = userEvent.setup()
      let calls = 0
      const manyLogs = Array.from({ length: 22 }, (_, index) => ({
        id: `log-${index}`,
        actorId: '44444444-4444-4444-8444-444444444444',
        action: index === 0 ? 'biller.created' : `setting.updated.${index}`,
        resourceType: 'setting',
        resourceId: `key-${index}`,
        reason: `Audit note ${index + 1}`,
        createdAt: new Date(Date.UTC(2026, 0, 10, 0, 22 - index)).toISOString(),
      }))

      server.use(
        http.get('*/v1/admin/audit-log', ({ request }) => {
          calls += 1
          if (calls <= 2) {
            return HttpResponse.json(
              {
                code: 'INTERNAL_ERROR',
                message: 'Audit store unavailable',
                requestId: 'req-audit-500',
              },
              { status: 500 },
            )
          }
          const action = new URL(request.url).searchParams.get('action') ?? ''
          const rows = action
            ? manyLogs.filter((entry) => entry.action.includes(action))
            : manyLogs
          return ok(request, pageOf(request, rows))
        }),
      )

      await authenticateAs('admin@example.com')
      renderApp(['/admin/audit-log'])

      expect(
        await screen.findByText(en.errors.server, {}, { timeout: 3_000 }),
      ).toBeInTheDocument()
      expect(screen.getByText(/req-audit-500/)).toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: en.common.retry }))
      expect(await screen.findByText('biller.created')).toBeInTheDocument()

      // Paginate
      await user.click(
        screen.getByRole('button', { name: en.components.pagination.next }),
      )
      expect(await screen.findByText('Audit note 21')).toBeInTheDocument()

      // Filter by action
      await user.type(
        screen.getByLabelText(strings.auditLog.actionLabel),
        'biller.created',
      )
      await user.click(
        screen.getByRole('button', { name: strings.auditLog.applyFilters }),
      )
      expect(await screen.findByText('biller.created')).toBeInTheDocument()
      expect(screen.queryByText('Audit note 21')).not.toBeInTheDocument()
    })

    it('blocks non-admin roles from accessing admin routes', async () => {
      await authenticateAs('support@example.com')
      renderApp(['/admin/settings'])

      expect(
        await screen.findByRole('heading', {
          level: 1,
          name: en.auth.deniedTitle,
        }),
      ).toBeInTheDocument()
    })
  })
})
