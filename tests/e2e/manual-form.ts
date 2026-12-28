import { expect, type Page } from '@playwright/test'

export async function openManualReport(page: Page) {
  const toggle = page.getByRole('button', { name: 'Manual report', exact: true })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await stillScreen(page)
}

/** Waits until the blocks that make room for something opened have reached their place. */
export async function stillScreen(page: Page) {
  await expect(page.locator('[data-gliding]')).toHaveCount(0)
}
