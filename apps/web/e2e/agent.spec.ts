import { expect, test } from '@playwright/test'
import {
  assertNoRuntimeErrors,
  loginViaUi,
  trackPageErrors,
} from './helpers'

test.describe('Agent workflows', () => {
  test('looks up customer with masked phone, performs cash top-up, and completes pay-on-behalf with commission', async ({
    page,
  }) => {
    const errors = trackPageErrors(page)

    await loginViaUi(page, 'agent@example.com', /\/customers$/)
    await expect(
      page.getByRole('heading', { name: 'Customer lookup' }),
    ).toBeVisible()

    // Look up customer by identifier and assert phone masking
    await page.getByLabel('Customer ID or phone number').fill('CUST-1001')
    await page.getByRole('button', { name: 'Find customer' }).click()

    await expect(page.getByText('Mona Hassan')).toBeVisible()
    await expect(page.getByText('•••••678')).toBeVisible()
    await expect(page.getByText('+201012345678')).toHaveCount(0)
    await expect(page.getByText('Basic')).toBeVisible()
    await expect(page.getByText('Active')).toBeVisible()

    await page.getByRole('button', { name: 'Select customer' }).click()

    // Connect agent cash top-up to selected customer
    await page.getByRole('link', { name: 'Cash top-up' }).click()
    await expect(page).toHaveURL(/\/wallet$/)

    await page.getByRole('button', { name: 'Top up' }).click()
    const topUpDialog = page.getByRole('dialog', { name: 'Add money' })
    await expect(topUpDialog.getByLabel('Customer account ID')).toHaveValue(
      '11111111-1111-4111-8111-111111111111',
    )
    await topUpDialog.getByLabel('Amount (EGP)').fill('75.00')
    await topUpDialog.getByRole('button', { name: 'Record cash top-up' }).click()
    await expect(topUpDialog).toBeHidden()

    // Pay on behalf of selected customer
    await page.getByRole('link', { name: 'Pay a bill' }).click()
    await expect(page).toHaveURL(/\/pay$/)
    await expect(
      page.getByRole('heading', { name: 'Pay on behalf of customer' }),
    ).toBeVisible()
    await expect(page.getByText('•••••678')).toBeVisible()

    await page.getByRole('radio', { name: /ElectroCo/i }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Meter number').fill('12345678')
    await page.getByRole('button', { name: 'Continue' }).click()

    await expect(page.getByText('Review')).toBeVisible()
    await page.getByRole('button', { name: 'Pay now' }).click()

    await expect(
      page.getByRole('heading', { name: 'Payment complete' }),
    ).toBeVisible()
    await expect(page.getByText('EGP 2.50')).toBeVisible()

    // Payments list shows commission earned by agent
    await page.getByRole('link', { name: 'Payments' }).click()
    await expect(page).toHaveURL(/\/payments$/)
    await expect(page.getByText('Commission').first()).toBeVisible()

    // Role boundaries: agent cannot access admin or support consoles
    await page.goto('/admin')
    await expect(
      page.getByRole('heading', { name: 'You do not have access' }),
    ).toBeVisible()

    assertNoRuntimeErrors(errors)
  })
})
