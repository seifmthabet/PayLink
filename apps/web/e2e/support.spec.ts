import { expect, test } from '@playwright/test'
import {
  assertNoRuntimeErrors,
  loginViaUi,
  switchAccountViaUi,
  trackPageErrors,
} from './helpers'

test.describe('Support console workflows', () => {
  test('reviews customer refund, manages user block/unblock, filters support payments, and resolves reconciliation item', async ({
    page,
  }) => {
    const errors = trackPageErrors(page)

    // Step 1: Customer submits a refund request in this session so MSW db holds a pending refund
    await loginViaUi(page, 'customer@example.com', /\/wallet$/)
    await page.getByRole('link', { name: 'Payments' }).click()
    await page.getByRole('link', { name: /PL-2026-00000042/ }).click()
    await page.getByRole('button', { name: 'Request refund' }).click()
    const custDialog = page.getByRole('dialog', { name: 'Request a refund' })
    await custDialog
      .getByLabel('Reason for refund')
      .fill('Biller service failed to vend electricity token.')
    await custDialog.getByRole('button', { name: 'Continue' }).click()
    await custDialog
      .getByRole('button', { name: 'Confirm refund request' })
      .click()
    await expect(custDialog).toBeHidden()

    // Step 2: Switch to Support in the same SPA session
    await switchAccountViaUi(page, 'support@example.com', /\/support$/)

    // Reference lookup on Support overview
    await page.getByLabel('Payment reference').fill('PL-2026-00000042')
    await page.getByRole('button', { name: 'Search' }).click()
    await expect(
      page.getByRole('heading', { name: 'Ledger entries' }),
    ).toBeVisible()

    // Support user search + block/unblock with confirmation
    await page.getByRole('link', { name: 'Users' }).click()
    await expect(page).toHaveURL(/\/support\/users$/)
    await page.getByLabel('Search query').fill('CUST-1001')
    await page.getByRole('button', { name: 'Search users' }).click()
    await expect(page.getByText('Mona Hassan')).toBeVisible()
    await expect(page.getByText('•••••678')).toBeVisible()
    await expect(page.getByText('+201012345678')).toHaveCount(0)

    await page.getByRole('button', { name: 'Block' }).first().click()
    const blockDialog = page.getByRole('dialog', {
      name: 'Block user account',
    })
    await blockDialog
      .getByLabel('Reason')
      .fill('Temporary review lock requested by customer.')
    await blockDialog.getByRole('button', { name: 'Confirm block' }).click()
    await expect(blockDialog).toBeHidden()
    await expect(page.getByText('Blocked').first()).toBeVisible()

    await page.getByRole('button', { name: 'Unblock' }).first().click()
    const unblockDialog = page.getByRole('dialog', {
      name: 'Unblock user account',
    })
    await unblockDialog.getByLabel('Reason').fill('Verification completed.')
    await unblockDialog
      .getByRole('button', { name: 'Confirm unblock' })
      .click()
    await expect(unblockDialog).toBeHidden()

    // Support payment listing with status filter
    await page.getByRole('link', { name: 'Payments', exact: true }).click()
    await expect(page).toHaveURL(/\/support\/payments$/)
    await expect(page.getByText('PL-2026-00000042')).toBeVisible()
    await page.getByLabel('Status').selectOption('SENT_TO_BILLER')
    await page.getByRole('button', { name: 'Apply filters' }).click()
    await expect(page.getByText('PL-2026-00000043')).toBeVisible()

    // Refund review queue -> approve pending refund
    await page.getByRole('link', { name: 'Refunds' }).click()
    await expect(page).toHaveURL(/\/support\/refunds$/)
    await expect(page.getByText('PL-2026-00000042')).toBeVisible()
    await page.getByRole('button', { name: 'Approve' }).first().click()
    const approveDialog = page.getByRole('dialog', {
      name: 'Approve refund request',
    })
    await approveDialog
      .getByRole('button', { name: 'Confirm approval' })
      .click()
    await expect(approveDialog).toBeHidden()
    await expect(
      page.getByText('Refund request for PL-2026-00000042 approved.'),
    ).toBeVisible()

    // Reconciliation queue -> mark unreviewed item as reviewed
    await page.getByRole('link', { name: 'Reconciliation' }).click()
    await expect(page).toHaveURL(/\/support\/reconciliation$/)
    await expect(page.getByText('PL-2026-00000042')).toBeVisible()
    await page.getByRole('button', { name: 'Mark reviewed' }).first().click()
    const reconDialog = page.getByRole('dialog', {
      name: 'Mark reconciliation item as reviewed',
    })
    await reconDialog
      .getByLabel('Notes (optional)')
      .fill('Verified settlement discrepancy against biller file.')
    await reconDialog
      .getByRole('button', { name: 'Confirm reviewed' })
      .click()
    await expect(reconDialog).toBeHidden()
    await expect(
      page.getByText('PL-2026-00000042 marked as reviewed.'),
    ).toBeVisible()

    assertNoRuntimeErrors(errors)
  })
})
