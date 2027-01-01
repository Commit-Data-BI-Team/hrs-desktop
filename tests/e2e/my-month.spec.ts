import { expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import type { ElectronApplication, Page } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { workDays } from '../../src/commitments'
import { emptyBesideCutNames, expectRows } from './row-look'
import { hiddenTest as test } from './hidden-screens'

// My month in the running app, with the numbers of the approved drawing: Wednesday December 23, 2026, 117:00 so
// far against 138:00 in the first 17 workdays of November, and two workdays without a report.
const NOW = '2026-12-23T10:00:00+02:00'
const SHOP = 'קמעונאות הדגמה'
const BI = 'פרויקט BI'
const LONG = 'קמעונאות הדגמה בינלאומית וסחר מקוון חטיבת צפון ודרום'
const tasks: [number, string, string, string][] = [
  [101, 'ייעוץ', SHOP, BI], [102, 'פיתוח', SHOP, BI], [103, 'שעות מומחה', 'ספורט הדגמה', 'מכרז BI'],
  [104, 'Architecture', 'Orchid Bank', 'Payments'], [105, 'Discovery', 'Orchid Bank', 'Mobile app'], [106, 'פנימי', 'Commit', 'ישיבות צוות']
]
type Report = { taskId: number; taskName: string; projectInstance: string; hours_HHMM: string; comment: string; reporting_from: string; from: string; to: string }
type Mode = 'ok' | 'error' | 'missing'
type Desk = {
  /** Months asked of HRS and not forced: what My month asks for, and the tray's own first read of a month. */
  asked: string[]
  held: string[]
  waiting: { month: string; go: () => void }[]
  failing: string[]
  goals: Mode
  sharing: Mode
  session: string
  /** Every report of the second account is one hour, so its numbers can never be mistaken. */
  brief: boolean
  /** The employee number of the Supabase profile, and whether its synced rows are held back. */
  employee: number
  sharingHeld: boolean
  /** As HRS really answers: the reports of a month have no start and end. */
  noTimes: boolean
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
function report(taskId: number, start: number, minutes: number, comment: string): Report {
  const task = tasks.find(item => item[0] === taskId)!
  return { taskId, taskName: task[1], projectInstance: task[3], hours_HHMM: clock(minutes), comment, reporting_from: 'OFFICE', from: clock(start), to: clock(start + minutes) }
}

// December: 6.5 client hours on each of 14 days and two internal ones on 13 of them. Earlier months: eight hours a
// day, two of them internal, with one hour more or less on as many of the first 17 workdays as the total needs.
const client: Record<number, number> = { 1: 101, 2: 101, 3: 102, 6: 103, 7: 101, 8: 104, 9: 104, 10: 102, 14: 101, 15: 103, 16: 105, 20: 101, 21: 104, 22: 101 }
const first17: Record<string, number> = { '2026-05': 130, '2026-06': 134, '2026-07': 138, '2026-08': 132, '2026-09': 126, '2026-10': 138, '2026-11': 138 }
const history: Record<string, Report[]> = {}
for (const [day, taskId] of Object.entries(client)) {
  history[`2026-12-${day.padStart(2, '0')}`] = [report(taskId, 540, 390, `Work of day ${day}`), ...(day === '22' ? [] : [report(106, 930, 120, 'ישיבת צוות')])]
}
for (const [month, hours] of Object.entries(first17)) {
  workDays(month, [], []).forEach((day, index) => {
    const extra = index < Math.abs(hours - 136) ? Math.sign(hours - 136) * 60 : 0
    history[day.date] = [report(101, 480, 360 + extra, 'שוטף'), report(106, 900, 120, 'ישיבת צוות')]
  })
}
delete history['2026-10-29'] // the only day that is missing in a past month, after its first 17 workdays

async function withMonth(role: 'manager' | 'employee', run: (page: Page, app: ElectronApplication) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-my-month-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: role, E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await page.clock.setFixedTime(NOW)
    await app.evaluate(({ ipcMain }, { role, tasks, history, SHOP, BI }) => {
      const desk: Desk = ((globalThis as any).monthDesk = {
        asked: [], held: [], waiting: [], failing: [], goals: 'ok', sharing: 'ok', session: 'session-a', brief: false, employee: role === 'manager' ? 1 : 2, sharingHeld: false, noTimes: false
      })
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      const me = desk.employee
      mock('supabase:getStatus', () => ({
        configured: true, url: 'https://e2e.supabase.invalid', hasPublishableKey: true, email: `${role}@example.com`,
        profile: { id: `e2e-${role}`, email: `${role}@example.com`, employee_id: desk.employee, display_name: 'Me', role }
      }))
      mock('hrs:getSessionKey', () => desk.session)
      mock('hrs:getWorkLogs', () => tasks.map(([taskId, taskName, customerName, projectName]) => ({
        taskId, taskName, customerName, projectName, projectInstance: projectName, projectColor: '#6bd1e7', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: []
      })))
      mock('hrs:getReports', async (start: string, end: string, force: boolean) => {
        const month = start.slice(0, 7)
        const brief = desk.brief
        if (!force) desk.asked.push(month)
        if (desk.held.includes(month)) await new Promise<void>(go => desk.waiting.push({ month, go }))
        if (desk.failing.includes(month)) throw new Error('HRS is away (fixture)')
        const days = []
        // HRS may know nothing at all about a month that has not started.
        for (let ms = Date.parse(start); month < '2027' && ms <= Date.parse(end); ms += 86400000) {
          const date = new Date(ms).toISOString().slice(0, 10)
          const reports = (history[date] ?? []).slice(0, brief ? 1 : 9).map(item => (brief ? { ...item, hours_HHMM: '01:00', from: '09:00', to: '10:00' } : item))
            .map(item => (desk.noTimes ? { ...item, from: undefined, to: undefined } : item))
          days.push({ date, reports, isHoliday: false, minWorkLog: new Date(ms).getUTCDay() > 4 ? 0 : 9 })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 0, closed_date: '2026-11-30' }
      })
      mock('hrs:logWork', () => { throw new Error('Nothing is saved in this test') })
      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => ({ phase: 'ready', notice: false, engineBytes: 0 }))
      mock('smart-log:extract', () => null)
      mock('smart-log:insights', () => [2, 0])
      const row = (id: number, name: string, customer: string, project: string, day: string, hours: number, task: string) => ({
        id: `${id}-${project}-${day}`, employee_id: id, employee_name: name, customer, project, task_id: 101, task_name: task, report_date: `2026-12-${day}`,
        seconds: hours * 3600, comment: '', reporting_from: 'OFFICE', from_time: '09:00', to_time: '10:00', shared_fictive_task_id: null, source: 'hrs'
      })
      mock('supabase:getWorkReports', async (start: string) => {
        if (desk.sharingHeld) await new Promise<void>(go => desk.waiting.push({ month: 'sharing', go }))
        if (desk.sharing === 'error') throw new Error('Supabase is away (fixture)')
        return start.startsWith('2026-12') ? [
          row(me, 'Me', SHOP, BI, '01', 1, 'Old sync'), // replaced by my live HRS rows
          row(11, 'דנה לוי', ` ${SHOP}`, BI, '02', 9, 'בדיקות'), row(11, 'דנה לוי', SHOP, BI, '03', 3, 'פיתוח'), row(12, 'עומר כץ', SHOP, BI, '03', 5, 'פיתוח'),
          row(11, 'דנה לוי', 'Umbra', 'Secret', '02', 4, 'Hidden'), row(12, 'עומר כץ', 'Umbra', 'Secret', '02', 4, 'Hidden'), // not my project
          row(11, 'דנה לוי', 'Commit', 'ישיבות צוות', '02', 2, 'Hidden') // internal
        ] : []
      })
      mock('supabase:getCommitments', (_scope: unknown, manage: unknown) => {
        if (desk.goals === 'error') throw new Error('Supabase is away (fixture)')
        if (desk.goals === 'missing') throw new Error('Allocations are not set up for this team yet. Ask an administrator.')
        return manage === true ? { people: [], rows: [] } : { people: [], rows: [
          { id: 'g1', profileId: `e2e-${role}`, customer: SHOP, project: BI, percent: 50, start: '2026-01-01', end: null },
          { id: 'g2', profileId: `e2e-${role}`, customer: 'Orchid Bank', project: 'Payments', percent: 30, start: '2026-01-01', end: null }
        ] }
      })
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: [{
        id: '00000000-0000-4000-8000-000000000001', shared: true, virtual: true, customerName: SHOP, projectName: BI, name: 'מודל נתונים', jiraIssueKey: 'DEMO-1',
        hrsTaskIds: [], assignedEmployees: [], plannedHours: 80, cappedHours: 80, projectCappedHours: 160, status: 'active'
      }] }))
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:getProjectUsage', (query: any) => ({ ...query, usedSeconds: 120 * 3600, contributorCount: 3, employees: [] }))
      const person = (id: number, fullName: string) => ({
        id: String(id), priorityId: String(id), fullName, role: 'Consultant', internalId: String(id), username: `user${id}`, email: `user${id}@example.invalid`,
        phone: '', pnl: '', nextPnl: '', userRoles: '', reportsTo: 'E2E Manager', active: true, isActive: true
      })
      mock('hrs:getEmployees', () => role === 'manager'
        ? { hasAccess: true, hasEmployees: true, currentEmployeeName: 'E2E Manager', currentEmployee: person(1, 'E2E Manager'), employees: [person(11, 'דנה לוי')], allEmployeesCount: 1, source: 'directReports' }
        : { hasAccess: false, hasEmployees: false, currentEmployeeName: null, currentEmployee: null, employees: [], allEmployeesCount: 0, source: 'none' })
      mock('hrs:getEmployeeHoursReport', (query: any) => ({
        fetchedAt: '2026-12-23T08:00:00Z', employeeId: '11', employeeName: 'דנה לוי', fromDate: query.fromDate, toDate: query.toDate, customerId: '', customerOptions: [],
        dateColumns: [], days: [], entries: [], totalMinutes: 0, sourceUrl: ''
      }))
    }, { role, tasks, history, SHOP, BI })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await run(page, app)
  } finally {
    await app.close().catch(() => undefined)
    await fs.rm(dir, { recursive: true, force: true })
  }
}

const set = (app: ElectronApplication, change: Partial<Desk>) => app.evaluate((_electron, change) => { Object.assign((globalThis as any).monthDesk, change) }, change)
const asked = (app: ElectronApplication) => app.evaluate(() => [...((globalThis as any).monthDesk as Desk).asked])
const release = (app: ElectronApplication, month: string) => app.evaluate((_electron, month) => {
  const desk = (globalThis as any).monthDesk as Desk
  desk.held = desk.held.filter(item => item !== month)
  if (month === 'sharing') desk.sharingHeld = false
  for (const item of desk.waiting) if (item.month === month) item.go()
}, month)
// The screens are tabs, the two arrows of the month are buttons.
const tab = (page: Page, name: string) =>
  page.getByRole(['Log', 'Team', 'My month', 'Sprint', 'Settings'].includes(name) ? 'tab' : 'button', { name, exact: true }).click()
const screen = (page: Page) => page.locator('.mm')
const total = (page: Page) => page.locator('.mm .tu-big')
// A row of the second card: its whole text is its name and its value.
const row = (page: Page, name: string) => page.locator('.mm-row > button').filter({ hasText: name })
const body = (page: Page, name: string) => page.locator('.mm-row').filter({ has: page.locator('> button', { hasText: name }) }).locator('> .mm-body')
const fits = (page: Page) => page.evaluate(async () => {
  // What is still moving is measured where it ends.
  await Promise.allSettled(document.getAnimations().map(move => move.finished))
  const root = document.querySelector('.mm')!
  const edge = root.getBoundingClientRect()
  const wide = [...root.querySelectorAll('*')].filter(item => {
    const box = item.getBoundingClientRect()
    return box.width > 0 && (box.right > edge.right + 0.5 || box.left < edge.left - 0.5)
  })
  // Every control is also high enough to hit.
  const low = [...root.querySelectorAll('button')].filter(item => item.getBoundingClientRect().height < 24)
  return document.documentElement.scrollWidth <= innerWidth && wide.length === 0 && low.length === 0
})

for (const role of ['manager', 'employee'] as const) {
  test(`shows the month as drawn to ${role === 'manager' ? 'a manager' : 'a regular employee'}`, async () => {
    await withMonth(role, async (page, app) => {
      await tab(page, 'My month')
      await expect(total(page)).toHaveText('117:00')
      await expect(screen(page).getByText('15% less than 1–23 Nov', { exact: true })).toHaveClass(/tu-warn/)
      await expect(screen(page)).toContainText('14 days reported · 2 days missing')
      await expect(screen(page).getByText('First 17 workdays of each month', { exact: true })).toBeVisible()

      // Six months, each with its exact numbers for a screen reader and, on focus or click, for everybody else.
      const bars = page.locator('.mm-bar')
      await expect(bars).toHaveText(['138Jul', '132Aug', '126Sep', '138Oct', '138Nov', '117Dec'])
      await expect(bars.nth(5)).toHaveClass(/is-current/)
      const november = page.getByRole('button', { name: '1–23 Nov, 2026: 138:00 (17 workdays) · full month 178:00', exact: true })
      await november.click()
      await expect(page.locator('.mm-basis')).toHaveText('1–23 Nov, 2026: 138:00 (17 workdays) · full month 178:00')
      await page.keyboard.press('Tab')
      await expect(page.locator('.mm-basis')).toHaveText('1–23 Dec, 2026: 117:00 (17 of 23 workdays)')
      await page.keyboard.press('Tab')

      for (const [name, value] of [['Time breakdown', '78% for customers'], ['Projects', '5'], ['My goals', '2'], ['Suggestions', '3'], ['Shared projects', '1']]) {
        await expect(row(page, name).first()).toHaveText(`${name}${value}`)
      }
      // The two months the tray had already read are read once more, from the main process's own cache.
      await expect.poll(async () => (await asked(app)).filter(month => month < '2026-11').sort()).toEqual(['2026-07', '2026-08', '2026-09', '2026-10'])

      // Colleagues' hours on the project we share, and nothing about their other work.
      await row(page, 'Shared projects').click()
      const shared = body(page, 'Shared projects')
      await expect(shared.locator('> .mm-line > button')).toHaveText([`${SHOP} / ${BI}69:00`])
      await expect(shared).toContainText('3 people')
      await expect(shared).toContainText('Cap 160:00')
      await expect(shared).toContainText('120:00 used by everybody so far, 75%')
      const people = shared.locator('.mm-line .mm-line')
      await expect(people).toHaveText(['You52:00', 'דנה לוי12:00', 'עומר כץ5:00'])
      await shared.getByRole('button', { name: 'דנה לוי' }).click()
      await expect(people.nth(1)).toContainText('בדיקות9:00')
      await expect(people.nth(1)).toContainText('פיתוח3:00')
      await expect(shared).not.toContainText(/Umbra|Secret|Hidden|ישיבות צוות|Old sync/)
      await expect(page.getByRole('tab', { name: 'Team', exact: true })).toHaveCount(role === 'manager' ? 1 : 0)
      expect(await fits(page)).toBe(true)

      await page.getByRole('button', { name: 'Export detailed XLSX report' }).click()
      const dialog = page.getByRole('dialog', { name: 'Export December 2026', exact: true })
      await expect(dialog.getByRole('textbox', { name: 'Customer' })).toHaveValue('All customers')
      await expect(dialog.getByRole('status')).toContainText(/^\d+ reports?/)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toBeHidden()
    })
  })
}

test('the export says when reports have no times, and when the month could not be read again', async () => {
  await withMonth('employee', async (page, app) => {
    await tab(page, 'My month')
    const facts = page.getByRole('dialog', { name: 'Export December 2026', exact: true }).getByRole('status')
    const says = async (words: string, yes: boolean) => {
      await page.getByRole('button', { name: 'Export detailed XLSX report' }).click()
      await expect(facts).toContainText(/^\d+ reports?/)
      if (yes) await expect(facts).toContainText(words)
      else await expect(facts).not.toContainText(words)
      await page.keyboard.press('Escape')
      await expect(facts).toHaveCount(0)
    }
    const times = 'Some reports have no start and end in HRS.', old = 'The reports could not be refreshed, so some may be missing.'
    await says(times, false)
    await set(app, { noTimes: true })
    await tab(page, 'Previous month')
    await tab(page, 'Next month')
    await says(times, true)
    await says(old, false)
    await set(app, { failing: ['2026-12'] })
    await tab(page, 'Previous month')
    await tab(page, 'Next month')
    await says(old, true)
  })
})

test('every row opens in place, a customer can be renamed there, and the missing day opens in the log', async () => {
  await withMonth('employee', async page => {
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('117:00')

    await row(page, 'Time breakdown').click()
    const breakdown = body(page, 'Time breakdown')
    await expect(breakdown.locator('li')).toHaveText(['Customers12% less91:0078%', 'Internal24% less26:0022%', 'MeetingsUnknown', 'No synced calendar for this month', 'Customers per reported daywas 11'])
    await expect(breakdown).toContainText('Compared with 1–23 Nov')
    await row(page, 'Time breakdown').click()
    await expect(breakdown).toHaveCount(0)

    await row(page, 'Projects').first().click()
    const projects = body(page, 'Projects').first()
    await expect(projects.locator('.mm-line')).toHaveText([
      `${SHOP} / ${BI}52:0044%`, 'Commit / ישיבות צוות26:0022%', 'Orchid Bank / Payments19:3017%', 'ספורט הדגמה / מכרז BI13:0011%', 'Orchid Bank / Mobile app6:306%'
    ])
    const shop = projects.locator('.mm-line').first()
    await shop.locator('> button').click()
    await expect(shop).toContainText('52:00 less than 1–23 Nov')
    await expect(shop.locator('li')).toHaveText(['ייעוץ39:00', 'פיתוח13:00'])
    await shop.getByRole('button', { name: '8 reports' }).click()
    await expect(shop.locator('li').nth(2)).toHaveText('Tue 22 Dec09:00–15:30ייעוץ6:30Work of day 22')
    await expect(shop.locator('li')).toHaveCount(10)

    // The name is changed on this computer only, everywhere on the screen, and can be taken back.
    await shop.getByRole('button', { name: `Rename customer ${SHOP}` }).click()
    const name = shop.getByRole('textbox', { name: 'Customer name' })
    await expect(name).toBeFocused()
    await name.fill('Not this one')
    await name.press('Escape')
    await expect(name).toHaveCount(0)
    await expect(shop.locator('> button')).toContainText(`${SHOP} / ${BI}`)
    await shop.getByRole('button', { name: `Rename customer ${SHOP}` }).click()
    await name.fill(LONG)
    await name.press('Enter')
    await expect(shop.locator('> button')).toContainText(`${LONG} / ${BI}`)
    expect(await fits(page)).toBe(true)
    await row(page, 'My goals').click()
    const goals = body(page, 'My goals')
    await expect(goals.locator('.commitment-meter')).toHaveCount(2)
    await expect(goals).toContainText(LONG)
    await expect(goals).toContainText(/Expected by now 76:30, 68% reached · 1–23 Nov: \d+%/)
    await row(page, 'Shared projects').click()
    await expect(body(page, 'Shared projects')).toContainText(LONG)
    await shop.getByRole('button', { name: `Rename customer ${LONG}` }).click()
    expect(await fits(page)).toBe(true) // with four rows, a project, its reports and the form open
    await shop.getByRole('button', { name: 'Reset', exact: true }).click()
    await expect(shop.locator('> button')).toContainText(`${SHOP} / ${BI}`)

    await row(page, 'Suggestions').click()
    const tips = body(page, 'Suggestions').locator('li')
    await expect(tips).toHaveCount(3)
    await expect(tips.nth(0)).toContainText('Orchid Bank / Payments is 26:24 behind the expected pace')
    await expect(tips.nth(1)).toHaveText('2 workdays so far have no logged time; fill them in or record the absence.')
    await body(page, 'Suggestions').getByRole('button', { name: 'Rank with local AI' }).click()
    await expect(tips).toHaveCount(2)
    await expect(tips.nth(0)).toContainText('Customer time is down 12% versus November at the same point')
    await body(page, 'Suggestions').getByRole('button', { name: 'Standard order' }).click()
    await expect(tips).toHaveCount(3)

    await page.getByRole('button', { name: '2 days missing' }).click()
    await expect(page.getByRole('grid', { name: 'Calendar', exact: true })).toBeVisible()
    await expect(page.locator('.tray-day-button.is-selected .tray-day-number')).toHaveText('13')
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await expect(screen(page)).toHaveCount(0)

    // With a synced calendar the meetings are known: two of my reports are exactly two of its events.
    await page.evaluate(() => window.hrs.setPreferences({
      meetingsCacheOwner: '',
      meetingsCache: { '2026-12': { updatedAt: '2026-12-23T08:00:00Z', meetings: ['01', '08', '09'].map(day => ({
        subject: day === '09' ? 'משהו אחר' : 'ישיבת צוות', startTime: `2026-12-${day} 15:30:00`, endTime: `2026-12-${day} 17:30:00`,
        participants: '', attendeeEmails: [], attendanceEmails: [], attendanceCount: 0
      })) } }
    }))
    await page.reload()
    await tab(page, 'My month')
    await row(page, 'Time breakdown').click()
    await expect(breakdown.locator('.mm-facts li').first()).toHaveText('Meetings4:003%')
    await expect(breakdown).toContainText('Part of the hours above · most on Tuesdays')
  })
})

test('every row that opens shows it at its end, all values stand on one edge, and a cut name leaves no hole', async () => {
  await withMonth('manager', async page => {
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('117:00')
    for (const name of ['Time breakdown', 'Projects', 'My goals', 'Shared projects']) await row(page, name).first().click()
    const lines = body(page, 'Projects').first().locator('> .mm-line')
    // A customer with a long name in each direction.
    for (const [nth, long] of [[0, LONG], [2, 'Orchid Bank International Holdings and Partners']] as const) {
      await lines.nth(nth).locator('> button').click()
      await lines.nth(nth).getByRole('button', { name: /^Rename customer/ }).click()
      await lines.nth(nth).getByRole('textbox', { name: 'Customer name' }).fill(long)
      await page.keyboard.press('Enter')
      await expect(lines.nth(nth).locator('> button')).toContainText(long)
      await lines.nth(nth).locator('> button').click()
    }
    const cut = await emptyBesideCutNames(page.locator('.mm-rows'))
    expect(cut.length).toBeGreaterThan(3)
    for (const empty of cut) expect(empty).toBeLessThan(1.5)
    await lines.first().locator('> button').click()
    await lines.first().getByRole('button', { name: '8 reports' }).click()
    await expectRows(page.locator('.mm-rows'), 12)
    expect(await fits(page)).toBe(true)
  })
})

test('when it stays unknown whose month it is, the waiting ends in one line and can be asked again', async () => {
  await withMonth('employee', async (page, app) => {
    await set(app, { session: '' })
    await page.reload()
    await tab(page, 'My month')
    await expect(screen(page).getByRole('alert')).toHaveText('Your month did not load. Try again')
    await expect(screen(page)).not.toContainText('Loading')
    await set(app, { session: 'session-a' })
    await tab(page, 'Try again')
    await expect(total(page)).toHaveText('117:00')
  })
})

test('another month never shows the numbers of the one before it, and every month is read once', async () => {
  await withMonth('employee', async (page, app) => {
    await tab(page, 'My month')
    await expect(page.locator('.mm-bar').first()).toHaveText('138Jul')
    await expect(total(page)).toHaveText('117:00')
    await row(page, 'Projects').first().click()

    // To a past month: whole months are compared, and only the month that is new on the screen is read.
    await tab(page, 'Previous month')
    await expect(total(page)).toHaveText('178:00')
    await expect(screen(page)).toContainText('22 days reported')
    await expect(screen(page)).toContainText('Full months')
    await expect(page.getByRole('button', { name: /missing/ })).toHaveCount(0)
    await expect(row(page, 'Shared projects')).toHaveText('Shared projects0')
    await expect(page.locator('.mm-bar').first()).toHaveText(/^\d+Jun$/)
    await expect.poll(async () => (await asked(app)).filter(month => month < '2026-10').sort()).toEqual(['2026-06', '2026-07', '2026-08', '2026-09'])

    // Two steps back while the first one is still on its way.
    await set(app, { held: ['2026-05'] })
    await tab(page, 'Previous month')
    await expect(total(page)).toHaveText(/^1\d\d:00$/)
    const october = await total(page).textContent()
    await expect(page.locator('.mm-bar').first()).toHaveText('May') // no number while it is being read
    await expect(page.getByRole('button', { name: 'May 2026: loading', exact: true })).toBeVisible()
    await release(app, '2026-05')
    await expect(page.locator('.mm-bar').first()).toHaveText(/^\d+May$/)
    await expect(total(page)).toHaveText(october!)

    // The missing day of a past month opens in the log of that month.
    await page.getByRole('button', { name: '1 day missing' }).click()
    await expect(page.locator('.tray-month-label')).toHaveText('October 2026')
    await expect(page.locator('.tray-day-button.is-selected .tray-day-number')).toHaveText('29')
    await tab(page, 'My month')
    await expect(total(page)).toHaveText(october!)
    await row(page, 'Projects').first().click()

    // A month that has not started has nothing yet, and a row without anything says so.
    for (let step = 0; step < 3; step += 1) await tab(page, 'Next month')
    await expect(page.locator('.tray-month-label')).toHaveText('January 2027')
    await expect(total(page)).toHaveText('0:00')
    await expect(screen(page)).toContainText('January has not started')
    await expect(screen(page)).toContainText('Full months · Dec to date')
    await expect(screen(page)).toContainText('No days reported yet')
    await expect(body(page, 'Projects').first()).toHaveText('Nothing reported in January 2027 yet.')
    await expect(row(page, 'My goals')).toHaveText('My goalsUnavailable')
    await row(page, 'My goals').click()
    await expect(body(page, 'My goals')).toHaveText('HRS has no complete work calendar for January 2027, so goals are not calculated.')
    await row(page, 'Suggestions').click()
    await expect(body(page, 'Suggestions')).toHaveText('Nothing to suggest for January 2027.')
    await row(page, 'Shared projects').click()
    await expect(body(page, 'Shared projects')).toHaveText('No colleague reported on your projects in January 2027.')

    // What was read once is there, however slow HRS is.
    await tab(page, 'Log') // back in October, the month of the day that is chosen there
    await tab(page, 'Next month')
    await expect(page.locator('.tray-month-label')).toHaveText('November 2026')
    await set(app, { held: ['2026-12'], asked: [] })
    await tab(page, 'Next month')
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('117:00')
    expect((await asked(app)).filter(month => month < '2026-10')).toEqual([])

    // After a new start nothing is, and it says that it is loading. The reply for a month that was left again changes nothing.
    await page.reload()
    await tab(page, 'My month')
    await expect(screen(page)).toContainText('Loading December 2026…')
    await expect(row(page, 'Projects').first()).toHaveText('Projects')
    await row(page, 'Projects').first().click()
    await expect(body(page, 'Projects').first()).toHaveText('Loading December 2026…')
    await expect(total(page)).toHaveCount(0)
    await tab(page, 'Previous month')
    await expect(total(page)).toHaveText('178:00')
    await release(app, '2026-12')
    await tab(page, 'Next month')
    await expect(total(page)).toHaveText('117:00')
  })
})

test('in a month that is over nothing of a goal is left: it is short, in the words of Log', async () => {
  await withMonth('employee', async page => {
    await tab(page, 'My month')
    await row(page, 'My goals').click()
    const goal = body(page, 'My goals').locator('.commitment-meter').filter({ hasText: 'Orchid Bank' })
    await expect(goal).toContainText(/Behind · 30% allocation · \d+:\d\d left, about [\d.]+ workdays/)
    await tab(page, 'Previous month')
    await expect(goal).toContainText('Behind · 30% allocation · 59:24 short of the goal')
    await expect(body(page, 'My goals')).not.toContainText(/left|workday/)
    await tab(page, 'Log')
    await tab(page, 'Previous month')
    await expect(page.locator('.quick-project-cap').filter({ hasText: 'Orchid Bank' })).toContainText('59:24 short of the goal')
  })
})

test('what cannot be loaded says so and can be asked for again', async () => {
  await withMonth('employee', async (page, app) => {
    await set(app, { failing: ['2026-11'], goals: 'error', sharing: 'error' })
    await page.reload()
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('117:00')
    await expect(screen(page)).toContainText('No comparison: November did not load')
    await expect(page.getByRole('button', { name: 'Nov 2026: did not load', exact: true })).toHaveText('!Nov')
    await set(app, { failing: [] })
    await page.locator('.mm > section').first().getByRole('button', { name: 'Try again' }).click()
    await expect(screen(page)).toContainText('15% less than 1–23 Nov')

    await expect(row(page, 'My goals')).toHaveText('My goalsUnavailable')
    await row(page, 'My goals').click()
    await expect(body(page, 'My goals')).toContainText('My goals could not be loaded.')
    await set(app, { goals: 'ok' })
    await body(page, 'My goals').getByRole('button', { name: 'Try again' }).click()
    await expect(row(page, 'My goals')).toHaveText('My goals2')
    await expect(body(page, 'My goals').locator('.commitment-meter')).toHaveCount(2)

    await expect(row(page, 'Shared projects')).toHaveText('Shared projectsUnavailable')
    await row(page, 'Shared projects').click()
    await set(app, { sharing: 'ok' })
    await body(page, 'Shared projects').getByRole('button', { name: 'Try again' }).click()
    await expect(row(page, 'Shared projects')).toHaveText('Shared projects1')

    // The visible month itself: no zero, no old number, one line that says it and offers to try again. Without the feature there is no row for goals.
    await set(app, { failing: ['2026-12'], goals: 'missing' })
    await page.reload()
    await tab(page, 'My month')
    await expect(page.getByRole('alert').filter({ hasText: 'December 2026 did not load.' })).toBeVisible()
    await expect(total(page)).toHaveCount(0)
    await expect(row(page, 'Projects').first()).toHaveText('Projects')
    await row(page, 'Projects').first().click()
    await expect(body(page, 'Projects').first()).toHaveText('December 2026 did not load.')
    await expect(screen(page).getByRole('button', { name: /Try again/ })).toHaveCount(1)
    await expect(row(page, 'My goals')).toHaveCount(0)
    await set(app, { failing: [] })
    await page.locator('.mm > section').first().getByRole('button', { name: 'Try again' }).click()
    await expect(total(page)).toHaveText('117:00')
  })
})

test('a late reply for one account never reaches the screen of the next one', async () => {
  await withMonth('employee', async (page, app) => {
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('117:00')
    await expect(page.locator('.mm-bar').first()).toHaveText('138Jul')

    // The first account asks for June, and before the answer another one is signed in to HRS.
    await set(app, { held: ['2026-06'] })
    await tab(page, 'Previous month')
    await expect(page.getByRole('button', { name: 'Jun 2026: loading', exact: true })).toHaveText('Jun')
    await set(app, { session: 'session-b', brief: true, held: ['2026-06', '2026-12'] })
    await tab(page, 'Next month')
    await expect(screen(page)).toContainText('Loading December 2026…')
    await expect(screen(page)).not.toContainText(/117|138|178/)
    await release(app, '2026-06')
    await release(app, '2026-12')
    await expect(total(page)).toHaveText('14:00')
    await expect(screen(page)).toContainText('18% less than 1–23 Nov') // 14 reports of an hour against 17
    await expect(screen(page)).not.toContainText(/117|138|178/)

    // The profile gets another employee number. The colleagues' rows read for the old one do not count as loaded.
    await expect(row(page, 'Shared projects')).toHaveText('Shared projects1')
    await set(app, { employee: 3, sharingHeld: true })
    await tab(page, 'Settings')
    await page.getByRole('button', { name: /^Supabase/ }).click()
    await tab(page, 'Refresh: Supabase')
    await expect(page.getByText(/employee number 3$/i)).toBeVisible()
    await tab(page, 'My month')
    await expect(total(page)).toHaveText('14:00')
    await expect(row(page, 'Shared projects')).toHaveText('Shared projects')
    await release(app, 'sharing')
    await expect(row(page, 'Shared projects')).toHaveText('Shared projects1')
  })
})
