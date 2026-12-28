import { expect } from '@playwright/test'
import { _electron as electron } from 'playwright'
import type { ElectronApplication, Page } from 'playwright'
import * as XLSX from 'xlsx'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// The app with an invented team. The window's clock stands still on the day of the approved drawing, so every date
// and forecast below is exact; the numbers come from one list of reports, once as HRS hours and once as synced rows.
export const TODAY = '2026-12-23'
export const HOLIDAY = '2026-12-08'
export const retail = 'קמעונאות הדגמה'
export const people = { manager: '1', dana: '11', omer: '12', noa: '13' }
export const profiles = {
  dana: '00000000-0000-4000-8000-00000000e101',
  omer: '00000000-0000-4000-8000-00000000e102',
  noa: '00000000-0000-4000-8000-00000000e103',
  former: '00000000-0000-4000-8000-00000000e104'
}

type Work = { employeeId: string; date: string; customer: string; project: string; task: string; from: string; to: string; comment: string; synced: boolean }
type Usage = { customer: string; project: string; cap: number; created: string; before: number; perDay: number }
export type TeamOptions = {
  role?: 'manager' | 'employee'
  /** Whether the server already sends the employee number of a profile. */
  employeeNumbers?: boolean
  work?: Work[]
  usage?: Usage[]
  names?: Record<string, string>
  /** As HRS really answers: the reports of a month have no start and end. */
  noTimes?: boolean
}

const minutes = (work: Pick<Work, 'from' | 'to'>) => Number(work.to.slice(0, 2)) * 60 + Number(work.to.slice(3)) - Number(work.from.slice(0, 2)) * 60 - Number(work.from.slice(3))
const nextDay = (date: string) => new Date(Date.parse(date) + 864e5).toISOString().slice(0, 10)
const weekday = (date: string) => new Date(date).getUTCDay()

/** Sunday to Thursday from the first of December through yesterday, without the holiday. */
export function finishedWorkdays() {
  const days: string[] = []
  for (let date = '2026-12-01'; date < TODAY; date = nextDay(date)) if (weekday(date) < 5 && date !== HOLIDAY) days.push(date)
  return days
}

/** Dana forgot 13 and 17 December, Omer the 22nd and is short on the 16th, Noa and the manager are complete. */
export function defaultWork(): Work[] {
  const work: Work[] = []
  const add = (employeeId: string, date: string, customer: string, project: string, task: string, from: string, to: string, comment: string, synced = true) =>
    work.push({ employeeId, date, customer, project, task, from, to, comment, synced })
  for (const date of finishedWorkdays()) {
    if (date !== '2026-12-13' && date !== '2026-12-17') {
      // The retail customer is on her days before the 10th only, so a customer filter hides whole days.
      if (date < '2026-12-10') add(people.dana, date, retail, 'פרויקט BI', 'אפיון', '09:00', '12:00', 'גיבוש דרישות')
      add(people.dana, date, 'Orchid Bank', 'Payments', 'Architecture', date < '2026-12-10' ? '12:00' : '09:00', '18:00', 'Review of the ledger')
    }
    if (date === '2026-12-16') add(people.omer, date, 'Orchid Bank', 'Payments', 'Development', '09:00', '13:00', 'Half a day')
    else if (date !== '2026-12-22') add(people.omer, date, 'Orchid Bank', 'Payments', 'Development', '09:00', '18:00', 'Payment screens')
    add(people.noa, date, 'Orchid Bank', 'Mobile app', 'Discovery', '09:00', '15:00', 'Interviews')
    add(people.noa, date, 'Commit', 'Team meetings', 'Weekly', '15:00', '18:00', 'Internal')
    add(people.manager, date, 'Commit', 'Management', 'One on one', '09:00', '18:00', 'Planning')
  }
  return work
}

/** 154:00 of 160:00 at 3:00 a day, as drawn, and a second project far from its end. */
const defaultUsage: Usage[] = [
  { customer: 'Orchid Bank', project: 'Payments', cap: 400, created: '2026-01-04', before: 100, perDay: 2 },
  { customer: retail, project: 'פרויקט BI', cap: 160, created: '2026-01-04', before: 94, perDay: 3 }
]

export async function withTeam(run: (page: Page, app: ElectronApplication) => Promise<void>, options: TeamOptions = {}) {
  const role = options.role ?? 'manager'
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-team-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: role, E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    const names: Record<string, string> = { [people.manager]: 'E2E Manager', [people.dana]: 'Dana Levi', [people.omer]: 'Omer Katz', [people.noa]: 'נועה בר', ...options.names }
    const work = (options.work ?? defaultWork()).map(item => ({ ...item, minutes: minutes(item) }))
    const install = () => app.evaluate(({ ipcMain }, fixture) => {
      const { role, names, people, profiles, holiday, today, employeeNumbers } = fixture
      const team = ((globalThis as any).team = {
        work: fixture.work, usage: fixture.usage, fail: [] as string[], hold: false, holdRows: false, waiting: [] as (() => void)[], active: 0, peak: 0,
        hours: [] as { employeeId: string; fromDate: string; toDate: string }[], employees: 0, writes: [] as unknown[], projects: [] as string[],
        exports: [] as { defaultPath: string; content: string }[], usageCalls: [] as string[], holidays: [] as string[], rowsFail: false, holidaysFail: false, usageFail: false,
        /** The own month of the manager does not load, and days off that only HRS knows. */
        reportsFail: false, daysOff: [] as string[],
        allocations: [{ id: 'a1', profileId: profiles.dana, customer: 'Orchid Bank', project: 'Payments', percent: 40, start: '2026-01-01', end: null }] as any[],
        release() { this.hold = this.holdRows = false; for (const go of this.waiting.splice(0)) go() }
      })
      const mock = (channel: string, fn: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, (_event, ...args) => fn(...args))
      }
      const hhmm = (value: number) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
      const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
      const range = (from: string, to: string) => { const days = []; for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 864e5) days.push(day(ms)); return days }
      const own = role === 'manager' ? people.manager : people.dana
      const taskIds = new Map<string, number>()
      const taskId = (item: any) => { const key = [item.customer, item.project, item.task].join('|'); if (!taskIds.has(key)) taskIds.set(key, 9001 + taskIds.size); return taskIds.get(key)! }
      for (const item of team.work) taskId(item)
      const catalog = () => [...taskIds].map(([key, id]) => {
        const [customerName, projectName, taskName] = key.split('|')
        return { taskId: id, taskName, customerName, projectName, projectInstance: projectName, projectColor: '#6bd1e7', reporting_mode: 'FROM_TO', commentsRequired: false, isActiveTask: true }
      })
      const employee = (id: string) => ({ id, priorityId: id, fullName: names[id], role: 'Consultant', internalId: id, username: `user${id}`, email: `user${id}@example.invalid`, phone: '', pnl: '', nextPnl: '', userRoles: '', reportsTo: '', positionType: '', maximumHours: '', isSubContractor: false, isActive: true, href: '' })
      mock('hrs:getWorkLogs', (date?: string) => catalog().map(task => ({ ...task, reports: team.work.filter((item: any) => item.employeeId === own && item.date === date && taskId(item) === task.taskId).map((item: any, index: number) => ({ id: index + 1, taskId: task.taskId, taskName: task.taskName, projectInstance: task.projectInstance, hours_HHMM: hhmm(item.minutes), hours: item.minutes / 60, comment: item.comment, reporting_from: 'OFFICE', from: item.from, to: item.to })) })))
      mock('hrs:getReports', (start: string, end: string) => team.reportsFail ? Promise.reject(new Error('HRS 503')) : ({
        days: range(start, end).map(date => ({
          date, isHoliday: false, minWorkLog: new Date(date).getUTCDay() < 5 && !team.daysOff.includes(date) ? 9 : 0,
          reports: team.work.filter((item: any) => item.employeeId === own && item.date === date).map((item: any) => ({ taskId: taskId(item), taskName: item.task, projectInstance: item.project, hours_HHMM: hhmm(item.minutes), comment: item.comment, reporting_from: 'OFFICE', ...(fixture.noTimes ? {} : { from: item.from, to: item.to }) }))
        })),
        weekend: 'Fri-Sat', totalDays: 31, totalHours: 0, totalHoursNeeded: 180, closed_date: '2026-11-30'
      }))
      mock('hrs:logWork', () => { team.writes.push('logWork'); throw new Error('Saving is off in this test') })
      mock('holidays:getIsraeli', (month: string) => {
        team.holidays.push(month)
        if (team.holidaysFail) throw new Error('No holidays')
        return holiday.startsWith(month) ? [{ date: holiday, name: 'חג הדגמה', nameEnglish: 'Demo holiday', category: 'major', yomTov: true }] : []
      })
      mock('hrs:getEmployees', () => {
        team.employees += 1
        return role === 'manager'
          ? { hasAccess: true, hasEmployees: true, currentEmployeeName: names[own], currentEmployee: employee(own), employees: Object.keys(names).filter(id => id !== own).map(employee), allEmployeesCount: Object.keys(names).length - 1, source: 'directReports' }
          : { hasAccess: false, hasEmployees: false, currentEmployeeName: null, currentEmployee: null, employees: [], allEmployeesCount: 0, source: 'none' }
      })
      mock('hrs:getEmployeeHoursReport', async (query: any) => {
        if (role !== 'manager') throw new Error('Employee data is available to managers only.')
        team.hours.push(query)
        team.active += 1
        team.peak = Math.max(team.peak, team.active)
        try {
          if (team.hold) await new Promise<void>(resolve => team.waiting.push(resolve))
          await new Promise(resolve => setTimeout(resolve, 20))
          if (team.fail.includes(query.employeeId)) throw new Error('employee hours 503')
          const entries = team.work.filter((item: any) => item.employeeId === query.employeeId && item.date >= query.fromDate && item.date <= query.toDate)
            .map((item: any) => ({ date: item.date, employee: names[query.employeeId], customer: item.customer, task: item.task, milestone: item.project, hoursHHMM: hhmm(item.minutes), minutes: item.minutes, rawValue: hhmm(item.minutes), taskId: String(taskId(item)) }))
          const dates = range(query.fromDate, query.toDate)
          const days = dates.map(date => ({ date, entries: entries.filter((entry: any) => entry.date === date), totalMinutes: entries.filter((entry: any) => entry.date === date).reduce((sum: number, entry: any) => sum + entry.minutes, 0) }))
          return { fetchedAt: `${today}T08:00:00.000Z`, employeeId: query.employeeId, employeeName: names[query.employeeId], fromDate: query.fromDate, toDate: query.toDate, customerId: '', customerOptions: [], dateColumns: dates, days, entries, totalMinutes: entries.reduce((sum: number, entry: any) => sum + entry.minutes, 0), sourceUrl: '' }
        } finally {
          team.active -= 1
        }
      })
      mock('supabase:getWorkReports', async (start: string, end: string) => {
        if (team.holdRows) await new Promise<void>(resolve => team.waiting.push(resolve))
        if (team.rowsFail) throw new Error('Supabase is away')
        return team.work.filter((item: any) => item.synced && item.date >= start && item.date <= end)
          .map((item: any, index: number) => ({ id: `row-${index}`, employee_id: Number(item.employeeId), employee_name: names[item.employeeId], customer: item.customer, project: item.project, task_id: taskId(item), task_name: item.task, report_date: item.date, seconds: item.minutes * 60, comment: item.comment, reporting_from: 'OFFICE', from_time: `${item.from}:00`, to_time: `${item.to}:00`, shared_fictive_task_id: null, source: 'hrs' }))
      })
      mock('supabase:getSharedFictiveTasks', () => ({
        available: true, globalHoursAvailable: true,
        tasks: team.usage.map((item: any, index: number) => ({ id: `00000000-0000-4000-8000-00000000f1${String(index).padStart(2, '0')}`, shared: true, virtual: true, customerName: item.customer, projectName: item.project, name: `Shared work ${index + 1}`, jiraIssueKey: `DEMO-${index + 1}`, hrsTaskIds: [], assignedEmployees: [], plannedHours: 10, cappedHours: 10, projectCappedHours: item.cap, projectBudgetCreatedAt: `${item.created}T08:00:00Z`, status: 'active' }))
      }))
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:getProjectUsage', (query: any) => {
        team.usageCalls.push(`${query.project}:${query.startDate}:${query.endDate}`)
        if (team.usageFail) throw new Error('Usage is away')
        const item = team.usage.find((entry: any) => entry.customer === query.customer && entry.project === query.project)
        if (!item) return { ...query, usedSeconds: 0, contributorCount: 0, employees: [] }
        // As the server does: nothing before the day the budget was created, and that day is told.
        const start = query.startDate > item.created ? query.startDate : item.created
        const end = query.endDate < today ? query.endDate : '2026-12-22'
        const workdays = range(start, end).filter(date => new Date(date).getUTCDay() < 5 && date !== holiday && date >= '2026-11-24').length
        return { ...query, startDate: start, usedSeconds: (workdays * item.perDay + (query.startDate < '2026-11-24' ? item.before : 0)) * 3600, contributorCount: 2, employees: [] }
      })
      mock('supabase:getCommitments', (_scope: unknown, manage: unknown) => {
        if (manage !== true) return { people: [], rows: [] }
        const numbers: Record<string, string> = { [profiles.dana]: people.dana, [profiles.omer]: people.omer, [profiles.noa]: people.noa, [profiles.former]: '99' }
        const titles: Record<string, string> = { [profiles.dana]: 'Dana Levi', [profiles.omer]: 'Omer K.', [profiles.noa]: 'נועה בר', [profiles.former]: 'Rina Former' }
        return { people: Object.entries(titles).map(([id, name]) => ({ id, name, ...(employeeNumbers ? { employeeId: numbers[id] } : {}) })), rows: team.allocations }
      })
      mock('supabase:getCommitmentProjects', (_scope: unknown, profileId: string) => {
        team.projects.push(profileId)
        return profileId === profiles.omer ? [{ customer: 'Orchid Bank', project: 'Payments' }] : [{ customer: fixture.retail, project: 'פרויקט BI' }]
      })
      mock('supabase:changeCommitment', (_scope: unknown, change: any) => {
        team.writes.push(change)
        if (change.kind === 'add') team.allocations.push({ id: `new-${team.writes.length}`, ...change.value })
        else team.allocations = team.allocations.map((row: any) => (row.id === change.id && change.kind === 'end' ? { ...row, end: change.end } : row))
      })
      mock('supabase:syncWorkReports', (payload: any) => ({ synced: payload?.rows?.length ?? 0 }))
      mock('supabase:prepareReportSync', () => 'snapshot')
      mock('app:saveExport', (payload: any) => { team.exports.push(payload); return `/tmp/${payload.defaultPath}` })
      mock('app:notify', () => undefined)
      mock('smart-log:status', () => ({ phase: 'off', notice: false, engineBytes: 0 }))
    }, { role, names, people, profiles, holiday: HOLIDAY, today: TODAY, work, usage: options.usage ?? defaultUsage, retail, employeeNumbers: options.employeeNumbers !== false, noTimes: options.noTimes === true })
    // Rarely the app is still starting and drops the call; setting the same handlers again changes nothing.
    await install().catch(error => (/context was destroyed/.test(String(error)) ? install() : Promise.reject(error)))
    await page.context().clock.setFixedTime(new Date(`${TODAY}T08:00:00Z`))
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await (await app.browserWindow(page)).evaluate(win => { win.show(); win.focus() })
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await run(page, app)
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
}

/** A value of the invented server. */
export const server = <T = any>(app: ElectronApplication, key: string) => app.evaluate((_electron, name) => (globalThis as any).team[name], key) as Promise<T>
export const change = (app: ElectronApplication, values: Record<string, unknown>) => app.evaluate((_electron, next) => { Object.assign((globalThis as any).team, next) }, values)

async function lastExport(app: ElectronApplication, sheet: string, raw = true) {
  const exports = await server<{ defaultPath: string; content: string }[]>(app, 'exports')
  const book = XLSX.read(exports[exports.length - 1].content, { type: 'base64' })
  return XLSX.utils.sheet_to_json<(string | number)[]>(book.Sheets[sheet], { header: 1, raw })
}
/** What the first lines of the last exported workbook say it is. */
export async function exportedScope(app: ElectronApplication) {
  const lines = new Map((await lastExport(app, 'Summary')).slice(0, 8).map(row => [row[0], row[1]]))
  return { month: lines.get('Month'), scope: lines.get('Scope'), customer: lines.get('Customer'), employees: lines.get('Employees'), entries: lines.get('Entries') }
}
/** The rows of the last exported workbook as they are shown, without its head and total. */
export async function exportedRows(app: ElectronApplication) {
  const rows = await lastExport(app, 'Detailed hours', false)
  return rows.slice(1, -1).map(row => ({ date: String(row[0]), employee: String(row[2]), customer: String(row[3]), project: String(row[4]), task: String(row[5]), from: String(row[6]), to: String(row[7]), duration: String(row[8]), comment: String(row[10] ?? '') }))
}
