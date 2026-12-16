import { expect, test } from '@playwright/test'
import {
  assertNoRuntimeErrors,
  loginViaUi,
  trackPageErrors,
} from './helpers'

test.describe('Customer journey', () => {
  test('completes wallet top-up, bill payment with polling, refund request, refunds filter, and notifications', async ({
    page,
  }) => {
    const errors = trackPageErrors(page)

    // 1. Login as customer
    await loginViaUi(page, 'customer@example.com', /\/wallet$/)
    await expect(page.getByRole('heading', { name: 'Wallet' })).toBeVisible()
    await expect(page.getByText('EGP 350.00').first()).toBeVisible()

    // 2. Top up wallet via simulated card
    await page.getByRole('button', { name: 'Top up' }).click()
    const dialog = page.getByRole('dialog', { name: 'Top up your wallet' })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel('Amount (EGP)').fill('100.00')
    await dialog.getByRole('button', { name: 'Top up with card' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.getByText('EGP 450.00').first()).toBeVisible()

    // 3. Complete async bill payment (TopUpNet -> 202 Processing -> polling -> Paid)
    await page.getByRole('link', { name: 'Pay a bill' }).click()
    await expect(page).toHaveURL(/\/pay$/)

    await page.getByRole('radio', { name: /TopUpNet/i }).check()
    await page.getByRole('button', { name: 'Continue' }).click()

    await page.getByLabel('Mobile number').fill('01012345678')
    await page.getByLabel('Amount').fill('25.00')
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByText('Review')).toBeVisible()
    await page.getByRole('button', { name: 'Pay now' }).click()

    await expect(
      page.getByRole('heading', { name: 'Payment processing' }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'View payment' }).click()
    await expect(page).toHaveURL(/\/payments\/PL-/)

    // Live polling updates status from Processing to Paid
    await expect(page.getByText('Paid').first()).toBeVisible({ timeout: 10_000 })

    // 4. Request a refund on seeded COMPLETED payment PL-2026-00000042
    await page.getByRole('link', { name: 'Payments' }).click()
    await expect(page).toHaveURL(/\/payments$/)
    await page.getByRole('link', { name: /PL-2026-00000042/ }).click()
    await expect(page).toHaveURL(/\/payments\/PL-2026-00000042$/)
    await expect(
      page.getByRole('button', { name: 'Request refund' }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Request refund' }).click()

    const refundDialog = page.getByRole('dialog', { name: 'Request a refund' })
    await expect(refundDialog).toBeVisible()

    // Validate 3-500 char minimum reason enforcement
    await refundDialog.getByLabel('Reason for refund').fill('ab')
    await refundDialog.getByRole('button', { name: 'Continue' }).click()
    await expect(
      refundDialog.getByText('Enter between 3 and 500 characters.'),
    ).toBeVisible()

    await refundDialog
      .getByLabel('Reason for refund')
      .fill('Meter token did not apply on meter.')
    await refundDialog.getByRole('button', { name: 'Continue' }).click()

    await expect(
      refundDialog.getByRole('heading', { name: 'Confirm refund request' }),
    ).toBeVisible()
    await refundDialog
      .getByRole('button', { name: 'Confirm refund request' })
      .click()
    await expect(refundDialog).toBeHidden()
    await expect(
      page.getByText('Your refund request is pending support review.'),
    ).toBeVisible()

    // 5. Refunds page with status filter
    await page.getByRole('link', { name: 'Refunds' }).click()
    await expect(page).toHaveURL(/\/refunds$/)
    await expect(page.getByText('PL-2026-00000042')).toBeVisible()
    await page.getByLabel('Status').selectOption('approved')
    await expect(page.getByText('No matching refund requests')).toBeVisible()
    await page.getByLabel('Status').selectOption('pending')
    await expect(page.getByText('PL-2026-00000042')).toBeVisible()

    // 6. Notifications page shows channel, status, and timestamps
    await page.getByRole('link', { name: 'Notifications' }).click()
    await expect(page).toHaveURL(/\/notifications$/)
    await expect(
      page.getByRole('heading', { name: 'Notifications' }),
    ).toBeVisible()
    await expect(page.getByText('Payment confirmed')).toBeVisible()
    await expect(page.getByText('SMS').first()).toBeVisible()
    await expect(page.getByText('Sent').first()).toBeVisible()

    assertNoRuntimeErrors(errors)
  })
})
