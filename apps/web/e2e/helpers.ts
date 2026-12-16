import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

export interface TrackedErrors {
  pageErrors: string[]
  consoleErrors: string[]
}

export function trackPageErrors(page: Page): TrackedErrors {
  const tracked: TrackedErrors = {
    pageErrors: [],
    consoleErrors: [],
  }

  page.on('pageerror', (error) => {
    tracked.pageErrors.push(error.message)
  })

  page.on('console', (message) => {
    if (message.type() === 'error') {
      tracked.consoleErrors.push(message.text())
    }
  })

  return tracked
}

export function assertNoRuntimeErrors(tracked: TrackedErrors): void {
  expect(tracked.pageErrors, 'Uncaught page errors').toEqual([])
  expect(tracked.consoleErrors, 'Console error logs').toEqual([])
}

export async function loginViaUi(
  page: Page,
  identifier: string,
  expectedPath: RegExp,
  password = 'password123',
): Promise<void> {
  await page.goto('/login')
  await page.getByLabel('Email or phone').fill(identifier)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(expectedPath)
}

export async function switchAccountViaUi(
  page: Page,
  identifier: string,
  expectedPath: RegExp,
  password = 'password123',
): Promise<void> {
  const logoutButton = page.getByRole('button', { name: 'Log out' })
  if (!(await logoutButton.isVisible().catch(() => false))) {
    // Open account popover in sidebar
    const accountTrigger = page
      .locator('#app-sidebar')
      .getByRole('button')
      .filter({ hasText: /Customer|Agent|Support|Admin/ })
    await accountTrigger.click()
  }
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL(/\/(login)?$/)
  if (!page.url().endsWith('/login')) {
    await page.getByRole('link', { name: 'Sign in' }).first().click()
    await expect(page).toHaveURL(/\/login$/)
  }
  await page.getByLabel('Email or phone').fill(identifier)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(expectedPath)
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
  expect(
    overflow.scrollWidth,
    `Horizontal overflow: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
  ).toBeLessThanOrEqual(overflow.innerWidth)
}

export async function assertAccessible(
  page: Page,
  routeLabel: string,
): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()

  expect(
    results.violations,
    `Axe accessibility violations on ${routeLabel}:\n${JSON.stringify(
      results.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        nodes: v.nodes.map((n) => n.target),
      })),
      null,
      2,
    )}`,
  ).toEqual([])
}
