import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { openManualReport } from './manual-form'

test('shared Jira task can be logged without a customer Epic mapping', async () => {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-shared-no-epic-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, HRS_E2E: '1', E2E_USE_FILE: '1' }
  })

  try {
    const tray = await app.firstWindow()
    await tray.waitForLoadState('domcontentloaded')
    await tray.evaluate(() => window.hrs.setTrayPinned(true))
    await tray.evaluate(async () => {
      await window.hrs.upsertProjectMission({
        customerName: 'Acme Labs',
        projectName: 'Website revamp',
        name: 'Discovery shared task',
        jiraIssueKey: 'VDA-147',
        hrsTaskIds: ['101'],
        virtual: true,
        assignedEmployees: [],
        plannedHours: null,
        cappedHours: null,
        status: 'in_progress',
        dependencies: []
      })
    })
    await tray.reload()
    await tray.evaluate(() => window.hrs.setTrayPinned(true))
    const browserWindow = await app.browserWindow(tray)
    await browserWindow.evaluate(current => {
      current.show()
      current.focus()
    })
    await openManualReport(tray)
    await tray
      .locator('.quicklog-recent-shortcut')
      .filter({ hasText: 'Acme Labs · Design sync' })
      .click()
    await expect(tray.getByRole('textbox', { name: 'Customer', exact: true })).toHaveValue('Acme Labs')
    await expect(tray.getByRole('textbox', { name: 'Task' })).toHaveValue(/Discovery shared task/)
    // Without a cap there is nothing to say about it.
    await expect(tray.locator('.manual-report')).not.toContainText(/cap/i)
    await expect(tray.locator('.manual-report').getByRole('meter')).toHaveCount(0)
    // Fixture days may already include 09:00–10:30 and 11:00–13:00.
    await tray.getByLabel('Start',{exact:true}).fill('14:00')
    await tray.getByLabel('End',{exact:true}).fill('15:00')
    await tray.getByLabel('Comment', { exact: true }).fill('Investigated the shared task')

    expect(await tray.evaluate(async () => (await window.hrs.getJiraMappings())['Acme Labs'])).toBeUndefined()
    await expect(tray.locator('.manual-jira')).toContainText('Also logged to Jira VDA-147')
    await expect(tray.getByRole('button', { name: 'Log work' })).toBeEnabled()
    await tray.getByRole('button', { name: 'Log work' }).click()
    await expect(tray.getByLabel('Comment', { exact: true })).toHaveValue('')
    // It counts in My projects, which has nothing before the first report of a month. It is folded while a report is written.
    const projects = tray.getByRole('button', { name: /^My projects/ })
    if (await projects.getAttribute('aria-expanded') === 'false') await projects.click()
    const acmeCap = tray.locator('.quick-project-cap').filter({ hasText: 'Acme Labs' })
    await expect(acmeCap.locator('.quick-project-hours').first()).toHaveText(/\d{1,3}:\d{2}/)
    await expect(acmeCap).not.toContainText('%')
  } finally {
    await app.close()
    await fs.rm(userDataDir, { recursive: true, force: true })
  }
})
