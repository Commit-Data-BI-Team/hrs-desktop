import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import dayjs from 'dayjs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { openManualReport } from './manual-form'

// Every finished workday of the month on screen expects 9 hours; day 1 to 3 are reported in full.
async function withTray(role: 'manager' | 'employee', run: (page: Page, app: ElectronApplication) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-log-screen-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: role, E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }) => {
      const state: any = ((globalThis as any).logScreen = { writes: [], days: {} })
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      mock('hrs:getReports', (start: string, end: string) => {
        const days = []
        for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86400000) {
          const date = new Date(ms).toISOString().slice(0, 10)
          const workday = new Date(ms).getUTCDay() < 5
          days.push({ date, reports: state.days[date] ?? [], isHoliday: false, minWorkLog: workday ? 9 : 0 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: end }
      })
      mock('hrs:logWork', ({ date, workLogs }: any) => {
        state.writes.push({ date, workLogs })
        state.days[date] = workLogs.map((log: any) => ({ ...log, taskName: 'Design sync', projectInstance: 'Website revamp' }))
        return true
      })
      mock('holidays:getIsraeli', () => [])
      mock('supabase:syncWorkReports', (payload: any) => ({ synced: payload.rows.length }))
      mock('supabase:prepareReportSync', () => 'snapshot')
    })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.locator('.tray-month-label')).toHaveText(dayjs().format('MMMM YYYY'))
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { recursive: true, force: true })
  }
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const day = (page: Page, number: number) =>
  page.locator('button.tray-day-button:not(.is-outside)').filter({ has: page.locator('.tray-day-number', { hasText: new RegExp(`^${number}$`) }) })

test('screens are named tabs, and looking at another month never moves the day being reported', async () => {
  await withTray('manager', async (page, app) => {
    await expect(page.getByRole('tab')).toHaveText(['Log', 'Team', 'My month', 'Sprint', 'Settings'])
    await expect(tab(page, 'Log')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#tray-panel')).toHaveAttribute('aria-labelledby', 'tray-tab-log')

    const chosen = dayjs().date(8)
    await day(page, 8).click()
    await openManualReport(page)
    await expect(page.getByLabel('Report date')).toHaveValue(chosen.format('YYYY-MM-DD'))
    await page.getByLabel('Comment', { exact: true }).fill('Half written')

    await tab(page, 'My month').click()
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(page.locator('.tray-month-label')).toHaveText(chosen.subtract(2, 'month').format('MMMM YYYY'))
    await tab(page, 'Log').click()
    await expect(page.locator('.tray-month-label')).toHaveText(chosen.format('MMMM YYYY'))
    await expect(day(page, 8)).toHaveClass(/is-selected/)
    await expect(page.getByLabel('Report date')).toHaveValue(chosen.format('YYYY-MM-DD'))
    await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('Half written')

    // On Log the arrows do choose a day of the other month.
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(page.getByLabel('Report date')).toHaveValue(chosen.subtract(1, 'month').format('YYYY-MM-DD'))

    await tab(page, 'Log').press('ArrowRight')
    await expect(tab(page, 'Team')).toBeFocused()
    await expect(tab(page, 'Team')).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('End')
    await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.tray-month-label')).toHaveCount(0) // Settings has no month
    await page.keyboard.press('Home')
    await expect(tab(page, 'Log')).toBeFocused()

    // Every header button is the one that receives a press anywhere on it, close and pin included.
    const blocked = () => page.locator('.tray-top button, .tray-window-controls button').evaluateAll(buttons => buttons.flatMap(button => {
      const { left, right, top, bottom } = button.getBoundingClientRect()
      const spots = [[left + 2, (top + bottom) / 2], [right - 2, (top + bottom) / 2], [(left + right) / 2, top + 2], [(left + right) / 2, bottom - 2]]
      return spots.every(([x, y]) => button.contains(document.elementFromPoint(x, y))) ? [] : [button.getAttribute('aria-label') || button.textContent]
    }))
    await expect(page.getByRole('button', { name: 'Next month', exact: true })).toBeVisible()
    await page.evaluate(() => Promise.all(document.getAnimations().map(move => move.finished.catch(() => {}))))
    expect(await blocked()).toEqual([])
    await (await app.browserWindow(page)).evaluate(win =>
      win.webContents.send('app:updateState', { state: 'available', version: '9.9.9', currentVersion: '1.0.0' }))
    await expect(page.locator('.tray-update-note')).toHaveText('Update available')
    expect(await blocked()).toEqual([])
  })
})

test('Log work names what is missing, goes there, and then shows how the day will look', async () => {
  await withTray('employee', async (page, app) => {
    await expect(page.getByRole('tab')).toHaveText(['Log', 'My month', 'Sprint', 'Settings'])
    await day(page, 1).click()
    await openManualReport(page)
    const go = page.getByRole('button', { name: 'Log work', exact: true })
    const note = page.locator('#manual-note')
    const writes = () => app.evaluate(() => (globalThis as any).logScreen.writes)
    await expect(go).toHaveAttribute('aria-disabled', 'true')
    await expect(note).toHaveText('Still needed: project and task, a comment')
    await expect(page.locator('.manual-report .is-missing')).toHaveCount(0) // nothing is red before it was tried

    await go.click({ force: true })
    const project = page.locator('.manual-report .pick-field').filter({ hasText: 'Project' })
    await expect(project).toHaveClass(/is-missing/)
    await expect(project.locator('input:visible').first()).toBeFocused()
    await page.keyboard.press('Escape')
    await page.locator('#manual-project').fill('Website')
    await page.getByRole('option', { name: /Website revamp/ }).click()
    await expect(page.locator('#manual-task')).toHaveValue('Design sync')
    // A click on what is chosen already keeps it. It used to empty the field, and the report then went out without its task.
    for (const [field, name] of [['#manual-project', 'Website revamp'], ['#manual-task', 'Design sync']]) {
      await page.locator(field).click()
      await page.getByRole('option', { name: new RegExp(name) }).click()
      await expect(page.locator(field)).toHaveValue(name)
    }
    await expect(note).toHaveText('Still needed: a comment')
    await go.click({ force: true })
    const comment = page.getByLabel('Comment', { exact: true })
    await expect(comment).toBeFocused()
    await comment.fill('Prepared the demo')
    await page.getByLabel('Start', { exact: true }).fill('10:00')
    await page.getByLabel('End', { exact: true }).fill('09:00')
    await expect(note).toHaveText('Still needed: an end time after the start')
    expect(await writes()).toEqual([])

    await page.getByLabel('End', { exact: true }).fill('13:30')
    const first = dayjs().date(1)
    const due = first.day() < 5 ? ' of 9:00' : ''
    await expect(note).toHaveText(`${first.format('ddd D MMM')} will have 3:30${due}`)
    await expect(go).toBeEnabled()
    await go.click()
    await expect.poll(async () => (await writes()).length).toBe(1)
    expect((await writes())[0].date).toBe(first.format('YYYY-MM-DD'))
    await expect(comment).toHaveValue('')

    // The day now has hours: the line tells this report from the day's total. Two letters are not a comment for HRS.
    await comment.fill('ab')
    await expect(note).toHaveText('Still needed: a comment of at least 3 letters')
    await comment.fill('Second part')
    await page.getByLabel('Start', { exact: true }).fill('14:00')
    await page.getByLabel('End', { exact: true }).fill('15:00')
    await expect(note).toHaveText(`+1:00 · ${first.format('ddd D MMM')} will have 4:30${due}`)
    await page.getByLabel('Report date').fill(dayjs().add(1, 'month').date(3).format('YYYY-MM-DD'))
    await expect(note).toContainText('future day, HRS may refuse it')
  })
})

test('the calendar shows one week while a report is written, and the whole month on request', async () => {
  await withTray('employee', async page => {
    const cells = page.locator('.tray-calendar .tray-day-button')
    const all = await cells.count()
    expect(all).toBeGreaterThan(27)
    await day(page, 8).click()
    await openManualReport(page)
    await expect(cells).toHaveCount(7)
    await expect(day(page, 8)).toHaveClass(/is-selected/)
    await page.getByRole('button', { name: 'Whole month', exact: true }).click()
    await expect(cells).toHaveCount(all)
    await day(page, 16).click()
    await page.getByRole('button', { name: 'One week', exact: true }).click()
    await expect(cells).toHaveCount(7)
    await expect(day(page, 16)).toHaveClass(/is-selected/)
    await page.getByRole('button', { name: 'Manual report', exact: true }).click()
    await expect(cells).toHaveCount(all)
  })
})

test('opening Jira and Slack keeps the screen, also while Jira takes its time', async () => {
  await withTray('employee', async (page, app) => {
    await openManualReport(page)
    await page.locator('#manual-project').fill('Website')
    await page.getByRole('option', { name: /Website revamp/ }).click()
    await page.getByLabel('Comment', { exact: true }).fill('Half written')
    // Anything that replaces the screen, also for one moment, is noticed.
    await page.evaluate(() => {
      const seen = ((window as any).loadingSeen = [] as string[])
      new MutationObserver(() => { if (document.querySelector('.tray-loading')) seen.push('loading') })
        .observe(document.body, { childList: true, subtree: true })
    })
    await app.evaluate(({ ipcMain }) => {
      const state: any = ((globalThis as any).jiraReads = { asked: 0, answered: 0 })
      ipcMain.removeHandler('jira:getStatus')
      ipcMain.handle('jira:getStatus', async () => {
        state.asked++
        await new Promise(done => setTimeout(done, 1500))
        state.answered++
        return { baseUrl: 'https://jira.local', email: 'e2e@jira.local', configured: true, hasCredentials: true, projectKey: 'VDA', projectKeys: ['VDA'], projectName: 'E2E' }
      })
    })
    await page.getByRole('button', { name: 'Update Jira and Slack' }).click()
    await expect(page.locator('.tray-communicate-panel')).toBeVisible()
    await expect.poll(() => app.evaluate(() => (globalThis as any).jiraReads)).toEqual({ asked: 1, answered: 1 })
    await expect(page.locator('.tray-communicate-panel')).toBeVisible()
    expect(await page.evaluate(() => (window as any).loadingSeen)).toEqual([])
    await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('Half written')
  })
})

test('tasks that did not load are named on the screen and can be asked for again', async () => {
  await withTray('employee', async (page, app) => {
    const tasks = await page.evaluate(() => window.hrs.getWorkLogs())
    expect(tasks.length).toBeGreaterThan(0)
    await app.evaluate(({ ipcMain }, list) => {
      const state: any = ((globalThis as any).taskReads = { broken: true })
      ipcMain.removeHandler('hrs:getWorkLogs')
      ipcMain.handle('hrs:getWorkLogs', async (_event, date) => {
        await new Promise(done => setTimeout(done, 400))
        if (state.broken && !date) throw new Error('HRS 502')
        return list
      })
    }, tasks as any)
    await page.reload()
    const message = page.locator('.tray-no-tasks'), smart = page.getByRole('button', { name: 'Open Smart Log' })
    await expect(message).toContainText('Your HRS tasks did not load, so nothing can be reported yet.')
    await expect(smart).toBeDisabled()
    await expect(page.locator('.tray-day-button').first()).toBeVisible()

    // Still broken: the same message stays and the screen does not go back to its loading lines.
    await page.evaluate(() => {
      const seen = ((window as any).loadingSeen = [] as string[])
      new MutationObserver(() => { if (document.querySelector('.tray-loading')) seen.push('loading') })
        .observe(document.body, { childList: true, subtree: true })
    })
    await message.getByRole('button', { name: 'Try again' }).click()
    await expect(message.getByRole('button', { name: 'Loading…' })).toBeDisabled()
    await expect(message.getByRole('button', { name: 'Try again' })).toBeEnabled()
    await expect(message).toContainText('did not load')

    await app.evaluate(() => { (globalThis as any).taskReads.broken = false })
    await message.getByRole('button', { name: 'Try again' }).click()
    await expect(message).toHaveCount(0)
    await expect(smart).toBeEnabled()
    expect(await page.evaluate(() => (window as any).loadingSeen)).toEqual([])
  })
})
