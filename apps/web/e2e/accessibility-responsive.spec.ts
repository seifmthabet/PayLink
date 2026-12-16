import { expect, test } from '@playwright/test'
import {
  assertAccessible,
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  loginViaUi,
  trackPageErrors,
} from './helpers'

test.describe('Accessibility and responsive layout', () => {
  test('passes WCAG 2.1 AA axe audits across public, customer, agent, support, and admin routes', async ({
    page,
  }) => {
    const errors = trackPageErrors(page)

    for (const path of ['/', '/login', '/register', '/non-existent-route']) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      await assertAccessible(page, `public ${path}`)
    }

    await loginViaUi(page, 'customer@example.com', /\/wallet$/)
    for (const [label, expectedUrl] of [
      ['Wallet', /\/wallet$/],
      ['Pay a bill', /\/pay$/],
      ['Payments', /\/payments$/],
      ['Refunds', /\/refunds$/],
      ['Notifications', /\/notifications$/],
    ] as const) {
      await page.getByRole('link', { name: label }).click()
      await expect(page).toHaveURL(expectedUrl)
      await expect(page.locator('#main-content')).toBeVisible()
      await assertAccessible(page, `customer ${label}`)
    }

    await loginViaUi(page, 'agent@example.com', /\/customers$/)
    await assertAccessible(page, 'agent /customers')

    await loginViaUi(page, 'support@example.com', /\/support$/)
    for (const [label, expectedUrl] of [
      ['Lookup & access', /\/support$/],
      ['Users', /\/support\/users$/],
      ['Payments', /\/support\/payments$/],
      ['Refunds', /\/support\/refunds$/],
      ['Reconciliation', /\/support\/reconciliation$/],
    ] as const) {
      await page.getByRole('link', { name: label, exact: true }).click()
      await expect(page).toHaveURL(expectedUrl)
      await expect(page.locator('#main-content')).toBeVisible()
      await assertAccessible(page, `support ${label}`)
    }

    await loginViaUi(page, 'admin@example.com', /\/admin$/)
    for (const [label, expectedUrl] of [
      ['Overview & billers', /\/admin$/],
      ['Users & KYC', /\/admin\/users$/],
      ['Promotions', /\/admin\/promotions$/],
      ['Settings', /\/admin\/settings$/],
      ['Reconciliation', /\/admin\/reconciliation$/],
      ['Audit log', /\/admin\/audit-log$/],
    ] as const) {
      await page.getByRole('link', { name: label, exact: true }).click()
      await expect(page).toHaveURL(expectedUrl)
      await expect(page.locator('#main-content')).toBeVisible()
      await assertAccessible(page, `admin ${label}`)
    }

    assertNoRuntimeErrors(errors)
  })

  test('supports keyboard navigation, dialog focus restoration, and mobile drawer escape focus', async ({
    page,
  }) => {
    await loginViaUi(page, 'customer@example.com', /\/wallet$/)

    // Top-up dialog opens via keyboard and restores focus on Escape
    const topUpTrigger = page.getByRole('button', { name: 'Top up' })
    await topUpTrigger.focus()
    await page.keyboard.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Top up your wallet' })
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(topUpTrigger).toBeFocused()

    // Mobile drawer menu focus management at 360px
    await page.setViewportSize({ width: 360, height: 800 })
    const menuTrigger = page.getByRole('button', { name: 'Menu' })
    await expect(menuTrigger).toBeVisible()
    await menuTrigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#app-sidebar')).toHaveAttribute('data-open', 'true')
    await page.keyboard.press('Escape')
    await expect(page.locator('#app-sidebar')).toHaveAttribute(
      'data-open',
      'false',
    )
    await expect(menuTrigger).toBeFocused()
  })

  for (const viewport of [
    { name: '360px mobile', width: 360, height: 800 },
    { name: '1280px desktop', width: 1280, height: 800 },
  ]) {
    test(`has zero horizontal overflow at ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })

      await page.goto('/login')
      await assertNoHorizontalOverflow(page)

      await loginViaUi(page, 'customer@example.com', /\/wallet$/)
      for (const [label, expectedUrl] of [
        ['Wallet', /\/wallet$/],
        ['Pay a bill', /\/pay$/],
        ['Payments', /\/payments$/],
        ['Refunds', /\/refunds$/],
        ['Notifications', /\/notifications$/],
      ] as const) {
        if (viewport.width < 800) {
          await page.getByRole('button', { name: 'Menu' }).click()
        }
        await page.getByRole('link', { name: label }).click()
        await expect(page).toHaveURL(expectedUrl)
        await expect(page.locator('#main-content')).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }

      await loginViaUi(page, 'support@example.com', /\/support$/)
      for (const [label, expectedUrl] of [
        ['Users', /\/support\/users$/],
        ['Refunds', /\/support\/refunds$/],
        ['Reconciliation', /\/support\/reconciliation$/],
      ] as const) {
        await page.getByRole('link', { name: label, exact: true }).click()
        await expect(page).toHaveURL(expectedUrl)
        await expect(page.locator('#main-content')).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }

      await loginViaUi(page, 'admin@example.com', /\/admin$/)
      for (const [label, expectedUrl] of [
        ['Overview & billers', /\/admin$/],
        ['Users & KYC', /\/admin\/users$/],
        ['Audit log', /\/admin\/audit-log$/],
      ] as const) {
        await page.getByRole('link', { name: label, exact: true }).click()
        await expect(page).toHaveURL(expectedUrl)
        await expect(page.locator('#main-content')).toBeVisible()
        await assertNoHorizontalOverflow(page)
      }
    })
  }
})
