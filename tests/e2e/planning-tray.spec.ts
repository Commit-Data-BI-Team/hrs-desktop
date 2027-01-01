import { expect, test } from '@playwright/test'
import { _electron as electron } from 'playwright'
import type { ElectronApplication, Locator, Page } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hiddenTest } from './hidden-screens'

const ids = {
  dana: '00000000-0000-4000-8000-00000000d101',
  omer: '00000000-0000-4000-8000-00000000d102',
  noa: '00000000-0000-4000-8000-00000000d103'
}
const hebrewClient = 'סולאר אנרגיה'
const now = new Date()
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
// Nobody else's work and nothing from the global HRS E2E task catalog may reach the selected person's chooser.
const foreign = (...names: string[]) => new RegExp([...names, 'Acme', 'Northwind', 'Globex', 'Website revamp', 'Core platform'].join('|'), 'i')
const read = (app: ElectronApplication, key: 'calls' | 'months' | 'writes') => app.evaluate((_electron, name) => (globalThis as any).planning[name], key)
// One IPC round trip plus a short beat, so replies the main process already sent have reached the rendered tray.
const settle = (page: Page) => page.evaluate(async () => {
  await window.hrs.setTrayPinned(true)
  await new Promise(resolve => setTimeout(resolve, 150))
})
// The tray uses icon buttons. Match the accessible name, not the icon's text.
async function openSection(page: Page, name: string, target: Locator) {
  if (!(await target.isVisible())) await page.getByRole('tab', { name, exact: true }).click()
  await expect(target).toBeVisible()
}

async function withTray(run: (page: Page, app: ElectronApplication) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-planning-tray-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'manager', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }, { ids, month, hebrewClient }) => {
      const state: { calls: string[]; months: string[]; writes: number; release: () => void } =
        ((globalThis as any).planning = { calls: [], months: [], writes: 0, release: () => {} })
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      const row = (taskId: number, taskName: string, projectInstance: string, from: string, to: string, hours_HHMM: string) =>
        ({ taskId, taskName, projectInstance, hours_HHMM, comment: 'Planning history', reporting_from: 'OFFICE', from, to })
      const past = [row(101, 'Design sync', 'Website revamp', '09:00', '14:00', '05:00'), row(102, 'Platform work', 'Core platform', '14:00', '17:00', '03:00')]
      const people = [{ id: ids.dana, name: 'Dana Levi' }, { id: ids.omer, name: 'Omer Katz' }, { id: ids.noa, name: 'נועה בר' }]
      const legacy = { id: 'legacy-allocation', profileId: ids.omer, customer: 'Legacy Vault', project: 'Legacy Vault', percent: 40, start: '2020-01-01', end: '2020-06-30' }
      const projects: Record<string, { customer: string; project: string }[]> = {
        [ids.dana]: [{ customer: 'Zephyr Foods', project: 'Zephyr Foods' }],
        [ids.omer]: [{ customer: 'Orchid Bank', project: 'Payments' }, { customer: 'Orchid Bank', project: 'Mobile app' }, { customer: hebrewClient, project: hebrewClient }]
      }
      mock('supabase:getCommitments', (_scope: unknown, manage: unknown) => (manage === true ? { people, rows: [legacy] } : { people: [], rows: [] }))
      mock('supabase:getCommitmentProjects', async (_scope: unknown, profileId: unknown) => {
        state.calls.push(String(profileId))
        // Dana's first reply is held until the test releases it, long after another person has been selected.
        if (profileId === ids.dana && state.calls.filter(id => id === ids.dana).length === 1) await new Promise<void>(resolve => { state.release = resolve })
        return projects[String(profileId)] ?? []
      })
      mock('supabase:changeCommitment', () => {
        state.writes += 1
        throw new Error('Writes are disabled in this test')
      })
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [] }))
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:getProjectUsage', (query: any) => ({ ...query, usedSeconds: 0, contributorCount: 0, employees: [] }))
      mock('holidays:getIsraeli', () => [])
      // Every requested date is returned: earlier months carry 8h on each Sun-Thu workday, the current month none.
      mock('hrs:getReports', (start: string, end: string) => {
        const days = []
        for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86400000) {
          const day = new Date(ms).toISOString().slice(0, 10)
          const workday = new Date(ms).getUTCDay() < 5
          if (!state.months.includes(day.slice(0, 7))) state.months.push(day.slice(0, 7))
          days.push({ date: day, reports: workday && day.slice(0, 7) < month ? past : [], isHoliday: false, minWorkLog: workday ? 9 : 0 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: end }
      })
    }, { ids, month, hebrewClient })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.locator('.tray-month-label')).toHaveText(now.toLocaleString('en-US', { month: 'long', year: 'numeric' }))
    await run(page, app)
    expect(await read(app, 'writes')).toBe(0)
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
}

test('manager allocation chooser lists only the selected person\'s own clients and projects', async () => {
  await withTray(async (page, app) => {
    await openSection(page, 'Team', page.locator('.commitments-toggle'))
    await page.locator('.commitments-toggle').click()
    await expect(page.locator('.commitments-person-head')).toHaveCount(3)
    expect(await read(app, 'calls')).toEqual([]) // nothing is listed before a person is expanded
    const person = (name: string) => page.locator('.commitments-person-head').filter({ hasText: name })
    const add = page.locator('.commitments-add')
    const options = (text: string) => add.locator('option').filter({ hasText: text })
    const selectWith = (text: string) => add.locator('select').filter({ has: page.locator('option', { hasText: text }) })
    const pick = async (select: Locator, text: string) =>
      select.selectOption(await select.locator('option').filter({ hasText: text }).first().evaluate(option => (option as HTMLOptionElement).value))

    await person('Dana').click() // her reply stays pending
    await expect.poll(() => read(app, 'calls')).toContain(ids.dana)
    await person('Omer').click()
    await expect(options('Orchid Bank')).toHaveCount(1) // one client label, although the client has two projects
    await expect(options(hebrewClient)).toHaveCount(1)
    await app.evaluate(() => (globalThis as any).planning.release())
    await settle(page)
    await expect(add).not.toContainText(foreign('Zephyr')) // the late reply for Dana never lands in Omer's chooser
    const client = selectWith('Orchid Bank')
    await pick(client, 'Orchid Bank')
    const project = selectWith('Payments')
    await expect(project).toHaveCount(1)
    await expect(project.locator('option').filter({ hasText: 'Mobile app' })).toHaveCount(1)
    await pick(client, hebrewClient)
    await expect(project).toHaveCount(0) // a single project is selected automatically, without a second chooser
    await expect(selectWith(hebrewClient)).toHaveCount(1)

    await person('נועה').click() // no reports: nothing carries over from Omer, older allocations or the HRS catalog
    await expect.poll(() => read(app, 'calls')).toContain(ids.noa)
    await settle(page)
    await expect(add).toBeVisible()
    await expect(add).not.toContainText(foreign('Orchid', 'Payments', 'Mobile app', 'Zephyr', 'Legacy Vault', 'סולאר'))

    await person('Dana').click()
    await expect(options('Zephyr Foods')).toHaveCount(1)
    await expect(add).not.toContainText(foreign('Orchid', 'Payments', 'Mobile app', 'Legacy Vault', 'סולאר'))
    expect([...new Set<string>(await read(app, 'calls'))].sort()).toEqual(Object.values(ids).sort()) // (scope, profileId) contract
  })
})

hiddenTest('My month shows six months of history for an empty month without a 100% drop or local AI ranking', async () => {
  await withTray(async (page, app) => {
    const month = page.locator('.mm')
    await openSection(page, 'My month', month)
    await expect(month.locator('.tu-big')).toHaveText('0:00')
    for (let back = 0; back < 6; back += 1) {
      const short = new Date(now.getFullYear(), now.getMonth() - back, 1).toLocaleString('en-US', { month: 'short' })
      await expect(month.getByText(new RegExp(`^\\s*${short}(?:\\W{0,3}\\d{2,4})?\\s*$`)).first()).toBeVisible()
    }
    await expect.poll(async () => (await read(app, 'months')).length).toBeGreaterThanOrEqual(6)
    await settle(page)
    const suggestions = month.getByRole('button', { name: /^Suggestions/ })
    await expect(suggestions).toHaveText('Suggestions0')
    await suggestions.click()
    await expect(suggestions).toHaveAttribute('aria-expanded', 'true')
    await expect(month).not.toContainText(/100\s*%|Rank with local AI/i)
    await expect(month.getByRole('button', { name: /local AI/i })).toHaveCount(0)
  })
})
