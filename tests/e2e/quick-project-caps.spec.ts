import { expect, test, type Locator } from '@playwright/test'
import { _electron as electron } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { monthGoals } from '../../src/commitments'

const ids = {
  exact: '00000000-0000-4000-8000-00000000a101',
  unrelated: '00000000-0000-4000-8000-00000000b101',
  globex: '00000000-0000-4000-8000-00000000c103'
}
const hebrewTask = 'בדיקות קבלה QA'

/** The smallest distance between two lines of opened details, and their line height as a factor of the text size. */
const roomIn = (details: Locator) => details.evaluate(element => {
  const lines = Array.from(element.querySelectorAll('dl > div, li > *')).map(line => line.getBoundingClientRect()).sort((a, b) => a.top - b.top)
  const style = getComputedStyle(element)
  return {
    lines: lines.length,
    gap: Math.round(Math.min(...lines.slice(1).map((line, index) => line.top - lines[index].bottom)) * 10) / 10,
    lineHeight: Math.round((parseFloat(style.lineHeight) / parseFloat(style.fontSize)) * 100) / 100
  }
})

test('tray lists only my actual month projects with cap progress or plain hours', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-quick-project-caps-'))
  const now = new Date()
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
  const monthLabel = (offset: number) =>
    new Date(now.getFullYear(), now.getMonth() + offset, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }, { date, ids, hebrewTask }) => {
      const state: { usage: unknown[] } = ((globalThis as any).quickCaps = { usage: [] })
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      const row = (taskId: number, taskName: string, projectInstance: string, from: string, to: string, hours_HHMM: string, comment: string) =>
        ({ taskId, taskName, projectInstance, hours_HHMM, comment, reporting_from: 'OFFICE', from, to })
      const reports = [
        row(101, 'Design sync', 'Website revamp', '09:00', '10:00', '01:00', `Mapped work [HRS-PM:${ids.exact}]`),
        row(101, 'Design sync', 'Website revamp', '10:00', '11:00', '01:00', 'Same base task without a mapping'),
        row(102, 'Platform work', 'Core platform', '11:00', '12:30', '01:30', 'Plain uncapped work'),
        row(103, 'Analytics work', 'Analytics', '13:00', '13:45', '00:45', `Shared work [HRS-PM:${ids.globex}]`)
      ]
      const mission = (id: string, customerName: string, projectName: string, name: string, hrsTaskId: string, cappedHours: number, projectCappedHours: number | null) =>
        ({ id, shared: true, virtual: true, customerName, projectName, name, jiraIssueKey: `VDA-${hrsTaskId}`, hrsTaskIds: [hrsTaskId], assignedEmployees: [], plannedHours: null, cappedHours, projectCappedHours, status: 'in_progress', dependencies: [], createdAt: '2025-01-01T00:00:00Z' })
      const used = (taskId: string, usedSeconds: number) =>
        ({ taskId, usedSeconds, contributorCount: 2, employees: [{ employeeId: 44, employeeName: 'Peer Coworker', seconds: usedSeconds }] })
      mock('hrs:getReports', (start: string, end: string) => {
        const days = []
        for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86400000) {
          const day = new Date(ms).toISOString().slice(0, 10)
          days.push({ date: day, reports: day === date ? reports : [], isHoliday: false, minWorkLog: 0 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: end }
      })
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [
        mission(ids.exact, 'Acme Labs', 'Website revamp', 'Exact capped task', '101', 4, 10),
        mission(ids.unrelated, 'Acme Labs', 'Website revamp', 'Unrelated capped task', '101', 10, 10),
        mission(ids.globex, 'Globex', 'Analytics', hebrewTask, '103', 5, null)
      ] }))
      mock('supabase:getSharedFictiveTaskUsage', () => [used(ids.exact, 10800), used(ids.unrelated, 32400), used(ids.globex, 3600)])
      mock('supabase:getProjectUsage', (query: any) => {
        state.usage.push(query)
        const capped = /acme/i.test(String(query?.customer))
        return { ...query, usedSeconds: capped ? 18000 : 0, contributorCount: capped ? 3 : 0, employees: [] }
      })
    }, { date, ids, hebrewTask })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.locator('.tray-month-label')).toHaveText(monthLabel(0))

    const caps = page.locator('.quick-project-caps')
    const card = (customer: string) => caps.locator('.quick-project-cap').filter({ hasText: customer })
    await expect(caps).toBeVisible()
    await expect(caps.locator('.quick-project-cap')).toHaveCount(3)
    const acme = card('Acme Labs') // 2h own, 5h of 10h project cap, 3h of 4h on the mapped task
    await expect(acme).toContainText('Website revamp')
    await expect(acme.locator('.quick-project-hours').first()).toHaveText('2:00')
    await expect(caps.locator('.quick-project-total strong')).toHaveText('4:15') // single header total: 2:00 + 1:30 + 0:45
    await expect(acme.getByRole('meter', { name: 'Project cap for Acme Labs / Website revamp' })).toHaveAttribute('aria-valuetext', /^5:00 of 10:00.*50%/)
    await expect(acme).toContainText(/Cap\s*50%/)
    await expect(acme).not.toContainText('Exact capped task') // tasks and their own caps open with a click
    await acme.getByRole('button', { name: /Acme Labs/ }).click()
    await expect(acme).toContainText('5:00 / 10:00 · 5:00 left')
    await expect(acme.getByText('Exact capped task').first()).toBeVisible()
    await expect(acme).toContainText(/Task cap\s*75%\s*3:00 \/ 4:00/)
    const room = await roomIn(acme.locator('.quick-project-details')) // what a click opens is not crowded
    expect(room.lines).toBeGreaterThanOrEqual(4)
    expect(room.gap).toBeGreaterThanOrEqual(8)
    expect(room.lineHeight).toBeGreaterThanOrEqual(1.5)
    const northwind = card('Northwind') // plain uncapped: hours only, one line
    await expect(northwind).toContainText('Core platform')
    await expect(northwind.locator('.quick-project-hours').first()).toHaveText('1:30')
    await expect(northwind).not.toContainText('%')
    await expect(northwind.getByRole('meter')).toHaveCount(0)
    const globex = card('Globex') // uncapped project, capped shared task: 1h of 5h
    await expect(globex.locator('.quick-project-hours').first()).toHaveText('0:45')
    await expect(globex).toContainText(/Task cap\s*20%/)
    await globex.getByRole('button', { name: /Globex/ }).click()
    await expect(globex.getByText(hebrewTask).first()).toBeVisible()
    await expect(caps).not.toContainText(/Unrelated capped task|90\s*%/)
    await expect(caps).not.toContainText(/Employees|Peer Coworker/i)
    expect(await page.evaluate(() => {
      const follows = (a: string, b: string) =>
        Boolean(document.querySelector(a)!.compareDocumentPosition(document.querySelector(b)!) & Node.DOCUMENT_POSITION_FOLLOWING)
      return follows('.log-overview', '.quick-project-caps') && follows('.quick-project-caps', '.tray-calendar-shell')
    })).toBe(true)

    // The customer gets another name here. HRS keeps its own, and Reset brings that back.
    const line = (name: string) => caps.locator('.quick-project-toggle').filter({ hasText: name })
    const rename = (name: string) => caps.getByRole('button', { name: `Rename customer ${name}`, exact: true })
    await line('Northwind').click()
    await rename('Northwind').click()
    const field = caps.getByRole('textbox', { name: /^Customer name/ })
    await expect(field).toBeFocused()
    await field.fill('Blue North')
    await caps.getByRole('button', { name: 'Save customer name', exact: true }).click()
    await expect(line('Blue North')).toContainText('Core platform')
    await expect(line('Northwind')).toHaveCount(0)
    await expect(caps).toContainText('In HRS: Northwind')
    await expect(rename('Blue North')).toBeFocused()
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await expect(line('Blue North')).toBeVisible()
    await line('Blue North').click()
    await rename('Blue North').click()
    await caps.getByRole('button', { name: 'Reset', exact: true }).click()
    await expect(line('Northwind')).toBeVisible()

    await page.getByRole('button', { name: 'Next month', exact: true }).click()
    await expect(page.locator('.tray-month-label')).toHaveText(monthLabel(1))
    await expect(caps).toBeHidden()
    const usage: any[] = await app.evaluate(() => (globalThis as any).quickCaps.usage)
    expect(usage.some(u => /acme/i.test(u.customer) && u.startDate === '1900-01-01' && u.endDate === '9999-12-31')).toBe(true)
    expect(usage.filter(u => /northwind|globex/i.test(`${u.customer} ${u.project}`))).toEqual([])
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
})

const clock = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`
const longName = 'תאגיד הדגמה לשירותים פיננסיים ודיגיטליים בע"מ', longProject = 'הקמת מחסן נתונים ארגוני ודוחות הנהלה שלב שני'

test('goal and cap of a project in one short row, details in place, folded while writing', async () => {
  test.setTimeout(90_000)
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-my-projects-'))
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
  const month = today.slice(0, 7)
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7)
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }) => {
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      // Every month has the same hours on its first day, so none of them is ever planned time.
      const state: any = ((globalThis as any).myProjects = {
        projects: [], goals: [], cap: null, used: 0, reply: 'ok', goalsFail: false, asked: 0, waiting: []
      })
      mock('hrs:getWorkLogs', () => state.projects.map(([customerName, projectName]: string[], i: number) =>
        ({ taskId: 900 + i, taskName: `Task ${i}`, customerName, projectName, projectInstance: projectName, projectColor: '#6bd1e7', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] })))
      mock('hrs:getReports', (start: string, end: string) => {
        const days = []
        for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 86400000) {
          const date = new Date(ms).toISOString().slice(0, 10)
          const reports = date.endsWith('-01')
            ? state.projects.flatMap(([, projectInstance, hours]: any[], i: number) =>
                hours ? [{ taskId: 900 + i, taskName: `Task ${i}`, projectInstance, hours_HHMM: `${String(hours).padStart(2, '0')}:00`, comment: 'Work', reporting_from: 'OFFICE', from: '', to: '' }] : [])
            : []
          days.push({ date, reports, isHoliday: false, minWorkLog: new Date(ms).getUTCDay() > 4 ? 0 : 9 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: '2020-01-01' }
      })
      mock('holidays:getIsraeli', () => [])
      mock('supabase:getCommitments', () => {
        if (state.goalsFail) throw new Error('offline')
        return { people: [], rows: state.goals.map(([customer, project, percent]: any[], i: number) => ({ id: `g${i}`, profileId: 'e2e-employee', customer, project, percent, start: '2020-01-01', end: null })) }
      })
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: state.cap === null ? [] : [{
        id: '00000000-0000-4000-8000-00000000a101', shared: true, virtual: true, customerName: state.projects[0][0], projectName: state.projects[0][1], name: 'Nobody reported on it', jiraIssueKey: 'DEMO-1',
        hrsTaskIds: ['1'], assignedEmployees: [], plannedHours: null, cappedHours: 0, projectCappedHours: state.cap, status: 'in_progress', dependencies: [], createdAt: '2025-01-01T00:00:00Z'
      }] }))
      mock('supabase:getProjectUsage', async (query: any) => {
        state.asked += 1
        const usedSeconds = state.used * 3600
        if (state.reply === 'fail') throw new Error('offline')
        if (state.reply === 'wait') await new Promise<void>(done => state.waiting.push(done))
        return { ...query, usedSeconds, contributorCount: 2, employees: [] }
      })
    })
    const change = (patch: Record<string, unknown>) => app.evaluate((_electron, patch) => { Object.assign((globalThis as any).myProjects, patch) }, patch)
    const asked = () => app.evaluate(() => (globalThis as any).myProjects.asked as number)
    const box = page.locator('.quick-project-caps')
    const row = (customer: string) => box.locator('.quick-project-cap').filter({ hasText: customer })
    const bar = (customer: string) => row(customer).getByRole('meter', { name: /^My goal for/ })
    const cap = (customer: string) => row(customer).getByRole('meter', { name: /^Project cap for/ })
    const show = async (patch: Record<string, unknown>) => {
      await change(patch)
      await page.reload()
      await page.evaluate(() => window.hrs.setTrayPinned(true))
      await expect(box).toBeVisible()
    }
    // The colour a bar really has, by the name of the shared token.
    const tone = (meter: ReturnType<typeof bar>) => meter.locator('i').evaluate(fill => {
      const colour = getComputedStyle(fill).backgroundColor
      const probe = fill.parentElement!.appendChild(document.createElement('b'))
      const name = ['--tu-warn', '--tu-ok', '--tu-bad', '--tu-accent'].find(token => {
        probe.style.backgroundColor = `var(${token})`
        return getComputedStyle(probe).backgroundColor === colour
      })
      probe.remove()
      return name
    })
    const target = (of: string, percent: number) =>
      monthGoals(of, today, [{ id: 'g', profileId: 'p', customer: 'A', project: 'B', percent, start: '2020-01-01', end: null }],
        Array.from({ length: 31 }, (_, n) => `${of}-${String(n + 1).padStart(2, '0')}`).map(date => ({ date, minWorkLog: new Date(`${date}T00:00Z`).getUTCDay() > 4 ? 0 : 9 })), [], [])[0].target
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })

    await show({
      projects: [['Orchid Bank', 'Payments', 10], ['Demo Sports', 'Tickets', 20], ['Quiet Client', 'Support', 3], ['New Client', 'Start', 0]],
      goals: [['Orchid Bank', 'Payments', 50], ['Demo Sports', 'Tickets', 5], ['New Client', 'Start', 20]], cap: 160, used: 154
    })
    // This month: my hours against my goal, what is left in hours and days, and how full the cap is.
    const goal = target(month, 50)
    await expect(box.locator('.quick-project-total')).toHaveText('33:00')
    await expect(row('Orchid Bank').locator('.quick-project-hours')).toHaveText(`10:00 / ${clock(goal)}`)
    await expect(row('Orchid Bank')).toContainText(new RegExp(`${clock(goal - 600)} left ≈ [\\d.]+ workdays`))
    await expect(row('Orchid Bank')).toContainText(/Cap\s*96%/)
    expect(await tone(cap('Orchid Bank'))).toBe('--tu-bad')
    await expect(row('Demo Sports')).toContainText('Goal reached')
    expect(await tone(bar('Demo Sports'))).toBe('--tu-ok')
    await expect(row('Quiet Client')).toHaveText(/^Quiet Client\s*\/\s*Support\s*3:00$/) // no goal and no cap: one line
    await expect(row('New Client').locator('.quick-project-hours')).toHaveText(`0:00 / ${clock(target(month, 20))}`)
    await expect(box.locator('.quick-project-cap').last()).toContainText('New Client')

    // One click opens everything about the project in place, a second click closes it.
    const toggle = row('Orchid Bank').getByRole('button', { name: /^Orchid Bank/ })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(row('Orchid Bank')).toContainText('50% of my time')
    await expect(row('Orchid Bank')).toContainText('154:00 / 160:00 · 6:00 left')
    await expect(row('Orchid Bank').getByRole('list', { name: 'My tasks in Orchid Bank / Payments' })).toHaveText(/Task 0\s*10:00/)
    await row('Orchid Bank').getByText('left ≈').click() // the whole row is the target, not only the name
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(row('Orchid Bank')).not.toContainText('of my time')

    // While a report is written only the title line stays. A click shows the list anyway, until the next time.
    const before = await asked()
    const manual = page.getByRole('button', { name: 'Manual report', exact: true })
    const title = box.getByRole('button', { name: /^My projects 33:00$/ })
    await expect(title).toHaveCount(0)
    await manual.click()
    await expect(title).toHaveAttribute('aria-expanded', 'false')
    await expect(box.locator('.quick-project-cap')).toHaveCount(0)
    await expect.poll(async () => (await box.boundingBox())!.height).toBeLessThan(45)
    await title.click()
    await expect(box.locator('.quick-project-cap')).toHaveCount(4)
    await expect(row('Orchid Bank')).toContainText(/Cap\s*96%/) // at once: nothing is loaded again
    await manual.click()
    await expect(title).toHaveCount(0)
    await expect(box.locator('.quick-project-cap')).toHaveCount(4)
    await manual.click()
    await expect(box.locator('.quick-project-cap')).toHaveCount(0)
    await manual.click()
    expect(await asked()).toBe(before)

    // A month that is over: what is missing is short, and the bar is yellow because the goal was not met.
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(row('Orchid Bank')).toContainText(`${clock(target(last, 50) - 600)} short of the goal`)
    expect(await tone(bar('Orchid Bank'))).toBe('--tu-warn')
    expect(await tone(bar('Demo Sports'))).toBe('--tu-ok')

    // Over the cap: more than 100%, never a longer bar. A cap of zero is no cap.
    await show({ used: 166 + 2 / 3 })
    await expect(row('Orchid Bank')).toContainText(/Cap\s*104%/)
    expect(await cap('Orchid Bank').evaluate(meter => meter.querySelector('i')!.getBoundingClientRect().width <= meter.getBoundingClientRect().width)).toBe(true)
    await toggle.click()
    await expect(row('Orchid Bank')).toContainText('166:40 / 160:00 · 6:40 over')
    await show({ cap: 0 })
    await expect(row('Orchid Bank')).toContainText('left ≈')
    await expect(row('Orchid Bank')).not.toContainText(/cap/i)

    // Usage that loads or fails is said in words and never looks like zero or like a full bar.
    await show({ cap: 160, reply: 'wait' })
    await expect(row('Orchid Bank').getByRole('img', { name: /Project cap for .*loading/ })).toBeVisible()
    await expect(cap('Orchid Bank')).toHaveCount(0)
    await expect(row('Orchid Bank')).not.toContainText('%')
    await show({ reply: 'fail' })
    await expect(row('Orchid Bank')).toContainText(/Cap\s*unavailable/)
    await expect(cap('Orchid Bank')).toHaveCount(0)
    await toggle.click()
    await expect(row('Orchid Bank')).toContainText(/Project cap\s*160:00 · the hours used are unavailable/)

    // An answer that was still on its way for one month never reaches the month on screen.
    await show({ reply: 'wait', used: 16 })
    await expect(row('Orchid Bank').getByRole('img', { name: /loading/ })).toBeVisible()
    await change({ reply: 'ok', used: 80 })
    await page.getByRole('button', { name: 'Previous month', exact: true }).click()
    await expect(row('Orchid Bank')).toContainText(/Cap\s*50%/)
    await app.evaluate(() => (globalThis as any).myProjects.waiting.forEach((done: () => void) => done()))
    await page.waitForTimeout(200)
    await expect(row('Orchid Bank')).toContainText(/Cap\s*50%/)

    // Goals that cannot be read are not silently missing.
    await show({ goalsFail: true })
    await expect(box).toContainText('My goals could not be loaded')
    await expect(row('Orchid Bank').locator('.quick-project-hours')).toHaveText('10:00')
    await change({ goalsFail: false })
    await box.getByRole('button', { name: 'Try again' }).click()
    await expect(row('Orchid Bank').locator('.quick-project-hours')).toHaveText(`10:00 / ${clock(goal)}`)
    await expect(box).not.toContainText('could not be loaded')

    // Many projects: six, and the rest on request. Long names give way, numbers do not, and nothing scrolls inside.
    await show({
      projects: [[longName, longProject, 9], ['Demo', longProject, 8], [longName, 'BI', 7], ...[6, 5, 4, 3, 2].map(hours => [`Client ${hours}`, 'Work', hours])],
      goals: [[longName, longProject, 50]]
    })
    await expect(box.locator('.quick-project-cap')).toHaveCount(6)
    await box.getByRole('button', { name: 'Show all 8' }).click()
    await expect(box.locator('.quick-project-cap')).toHaveCount(8)
    const cut = () => box.evaluate(section => {
      const edge = section.getBoundingClientRect()
      const numbers = Array.from(section.querySelectorAll('.tu-num, .quick-project-percent'))
      return {
        outside: Array.from(section.querySelectorAll('*')).filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < edge.left - 1 || r.right > edge.right + 1) }).length,
        numbers: numbers.filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length,
        scrolls: Array.from(section.querySelectorAll('*')).filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY)).length
      }
    })
    expect(await cut()).toEqual({ outside: 0, numbers: 0, scrolls: 0 })
    await box.locator('.quick-project-toggle').first().click()
    await expect(box).toContainText('50% of my time')
    expect(await cut()).toEqual({ outside: 0, numbers: 0, scrolls: 0 })
    await box.getByRole('button', { name: 'Show fewer' }).click()
    await expect(box.locator('.quick-project-cap')).toHaveCount(6)
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
})
