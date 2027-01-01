import { expect, test } from '@playwright/test'
import type { ElectronApplication, Page } from 'playwright'
import { withTeam } from './team-app'

// One failed read of the employee list must not take the Team tab away for the rest of the session.
// "HRS session or reports changed. Refresh and try again." is what electron/ipc/hrs.ts (cachedRead) really throws
// when a report is saved while HRS is still answering; "HRS 503" stands for any other passing failure.
const failNext = (app: ElectronApplication, message: string) => app.evaluate(({ ipcMain }, message) => {
  const box = globalThis as any
  box.employeeList ??= (ipcMain as any)._invokeHandlers.get('hrs:getEmployees')
  let failed = false
  ipcMain.removeHandler('hrs:getEmployees')
  ipcMain.handle('hrs:getEmployees', (...args) => {
    if (failed) return box.employeeList(...args)
    failed = true
    throw new Error(message)
  })
}, message)
const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })

test('Team comes back after one failed read of the employee list', async () => {
  await withTeam(async (page, app) => {
    // At the start: the first read fails, every later one works.
    await failNext(app, 'HRS 503')
    await page.reload()
    await expect(tab(page, 'Log')).toBeVisible()
    await page.waitForTimeout(1500)
    await tab(page, 'Settings').click()
    await tab(page, 'Log').click()
    await expect.soft(tab(page, 'Team'), 'after a failed first read, opening Log again').toBeVisible()

    // With Team open: a report is saved while its refresh is being answered.
    await page.reload()
    await expect(tab(page, 'Team')).toBeVisible()
    await tab(page, 'Settings').click()
    await failNext(app, 'HRS session or reports changed. Refresh and try again.')
    await tab(page, 'Team').click()
    await page.waitForTimeout(1500)
    await expect.soft(tab(page, 'Team'), 'after a refresh that was overtaken by a save').toBeVisible()
    await tab(page, 'Log').click()
    await tab(page, 'Settings').click()
    await expect(tab(page, 'Team'), 'after opening two other screens').toBeVisible()
  })
})
