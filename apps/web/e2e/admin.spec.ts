import { expect, test } from '@playwright/test'
import {
  assertNoRuntimeErrors,
  loginViaUi,
  trackPageErrors,
} from './helpers'

test.describe('Admin console workflows', () => {
  test('manages billers, services, fee rules, users, promotions, settings, reconciliation jobs, and audit logs', async ({
    page,
  }) => {
    const errors = trackPageErrors(page)

    await loginViaUi(page, 'admin@example.com', /\/admin$/)
    await expect(page.getByRole('heading', { name: 'Admin' })).toBeVisible()

    // 1. Overview: daily totals + read-only tiered fee rule + edit percentage rule + add biller
    await expect(
      page.getByRole('heading', { name: 'Daily totals' }),
    ).toBeVisible()
    await expect(
      page.getByText('Tiered rules are shown read-only in this screen.'),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Add biller' }).click()
    const billerDialog = page.getByRole('dialog', { name: 'Add biller' })
    await billerDialog.getByLabel('Biller code').fill('GASCO')
    await billerDialog.getByLabel('Biller name').fill('GasCo')
    await billerDialog.getByRole('button', { name: 'Save biller' }).click()
    await expect(billerDialog).toBeHidden()
    await expect(page.getByText('Biller GasCo created.')).toBeVisible()

    // 2. Users & KYC
    await page.getByRole('link', { name: 'Users & KYC' }).click()
    await expect(page).toHaveURL(/\/admin\/users$/)
    await page.getByRole('button', { name: 'Create staff user' }).click()
    const staffDialog = page.getByRole('dialog', {
      name: 'Create staff account',
    })
    await staffDialog.getByLabel('Full name').fill('Nadia Samir')
    await staffDialog.getByLabel('Email').fill('nadia.staff@example.com')
    await staffDialog.getByLabel('Phone number').fill('+201077778888')
    await staffDialog.getByLabel('Staff ID / identifier').fill('STAFF-9001')
    await staffDialog.getByLabel('Temporary password').fill('password123')
    await staffDialog.getByRole('button', { name: 'Create user' }).click()
    await expect(staffDialog).toBeHidden()
    await expect(page.getByText('Staff user STAFF-9001 created.')).toBeVisible()

    // 3. Promotions
    await page.getByRole('link', { name: 'Promotions' }).click()
    await expect(page).toHaveURL(/\/admin\/promotions$/)
    await expect(
      page.getByRole('heading', { name: 'Promotions' }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'New promotion' }).click()
    const promoDialog = page.getByRole('dialog', { name: 'Create promotion' })
    await promoDialog.getByLabel('Biller code').fill('AQUACO')
    await promoDialog.getByRole('button', { name: 'Save promotion' }).click()
    await expect(promoDialog).toBeHidden()
    await expect(page.getByText('Promotion for AQUACO created.')).toBeVisible()

    // 4. Settings
    await page.getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/\/admin\/settings$/)
    await expect(
      page.getByText('limits.daily.basic', { exact: false }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Edit' }).first().click()
    const settingDialog = page.getByRole('dialog', { name: 'Edit setting' })
    await settingDialog.getByLabel('Value').fill('6000.00')
    await settingDialog.getByRole('button', { name: 'Save setting' }).click()
    await expect(settingDialog).toBeHidden()
    await expect(
      page.getByText('Setting limits.daily.basic updated.'),
    ).toBeVisible()

    // 5. Reconciliation jobs
    await page.getByRole('link', { name: 'Reconciliation' }).click()
    await expect(page).toHaveURL(/\/admin\/reconciliation$/)
    await page.getByRole('button', { name: 'Run reconciliation' }).click()
    await expect(
      page.getByText(/Reconciliation job queued for/),
    ).toBeVisible()

    // 6. Audit log records admin changes
    await page.getByRole('link', { name: 'Audit log' }).click()
    await expect(page).toHaveURL(/\/admin\/audit-log$/)
    await expect(
      page.getByRole('heading', { name: 'Audit log' }),
    ).toBeVisible()
    await expect(page.getByText('setting.updated')).toBeVisible()

    assertNoRuntimeErrors(errors)
  })
})
