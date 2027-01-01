import { expect, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import dayjs from 'dayjs'

// The app for tests of saving: its own HRS writer (guard, queue per day, read back) works on days in memory; every other
// system is a small ledger that can be slow, refuse or lose an answer for one day. All names are invented.
const SHARED = '00000000-0000-4000-8000-000000000001'
export type Row = { taskId: number; from: string; to: string; comment: string }
export const row = (taskId: number, from: string, to: string, comment: string): Row => ({ taskId, from, to, comment })

// Workdays (Sun-Thu) of the previous month: never today.
export const month = dayjs().subtract(1, 'month')
export const workdays = Array.from({ length: month.daysInMonth() }, (_, i) => month.date(i + 1)).filter(d => d.day() < 5).map(d => d.format('YYYY-MM-DD'))
const sunday = Array.from({ length: 7 }, (_, i) => month.date(8 + i)).find(d => d.day() === 0)!
export const days = Array.from({ length: 5 }, (_, i) => sunday.add(i, 'day').format('YYYY-MM-DD'))

export type Fake = Record<string, any>
export type Ctx = {
  app: ElectronApplication; page: Page
  get: () => Promise<Fake>
  set: (patch: Fake) => Promise<void>
  /** Somebody else writes this day in HRS, for example on the web. */
  web: (date: string, rows: Row[]) => Promise<void>
  hours: () => Promise<Record<string, string[]>>
}

export async function run(seed: { full?: boolean; [key: string]: any }, body: (ctx: Ctx) => Promise<void>) {
  const { full, ...values } = seed
  const dir = await mkdtemp(path.join(tmpdir(), 'hrs-saving-'))
  const app = await electron.launch({
    args: ['.', '--user-data-dir=' + dir],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'employee', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(12_000)
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(async ({ ipcMain }, { values, all, fullDays, today, SHARED }) => {
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...a: any[]) => any>
      const real = { log: handlers.get('hrs:logWork')!, del: handlers.get('hrs:deleteLog')!, reports: handlers.get('hrs:getReports')! }
      const wait = (ms: number) => new Promise(done => setTimeout(done, ms))
      const mock = (name: string, f: (...a: any[]) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, (_event, ...a) => f(...a))
      }
      const tasks = [
        [101, 'Design sync', 'Acme Labs', 'Website revamp'], [102, 'Triage', 'Northwind', 'Core platform'], [103, 'Reporting', 'Globex', 'Analytics']
      ].map(([taskId, taskName, customerName, projectName]) => ({
        taskId, taskName, customerName, projectName, projectInstance: projectName, reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true
      }))
      const x: any = {
        session: 'e2e', signedIn: true, user: '',
        pause: 0, dayPause: 0, monthPause: 0, monthFails: false,
        // dayAway: HRS does not answer for single days, monthBehind: it answers a month as it was before the last saves.
        mode: {}, dayAway: false, monthBehind: false, months: {}, posts: [], webWrites: 0,
        // As HRS really answers: the month without times, every slot inside its task in the details of the day.
        // details: the days that were asked for anew. The window also asks for days with a meeting to report by itself, at any time.
        // noDays: HRS does not answer for a single day.
        noTimes: false, noDays: false, details: [], held: {},
        // startsFail: the team server does not answer when a report of an earlier day moves the first day of its shared task.
        // projectHours: who set the cap of which project. capFails: why the team server refuses another one.
        sync: [], sbFail: [], usageBase: {}, reserved: [], released: [], shared: [], starts: [], startsFail: false, projectHours: [], caps: [], capFails: '',
        jira: [], jiraFail: [], worklogs: [], slack: [], slackFail: false, slackOn: false,
        meetings: [], ...values
      }
      Object.assign(globalThis, { fixture: x })
      const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
      const length = (r: any) => (m(r.to) || 1440) - m(r.from) // until midnight is 00:00
      const hhmm = (n: number) => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
      const names = (r: any) => { const t = tasks.find(t => t.taskId === Number(r.taskId)); return { ...r, taskName: t?.taskName, projectInstance: t?.projectInstance } }
      x.read = async (date: string) => (await real.reports(null, date, date)).days[0].reports
      x.put = async (date: string, rows: any[]) => {
        x.webWrites++
        const list = rows.map((r: any, i: number) => ({
          id: i + 1, from: r.from, to: r.to, hours: length(r) / 60, hours_HHMM: hhmm(length(r)),
          comment: r.comment, notSaved: false, reporting_from: r.reporting_from ?? 'OFFICE', taskId: r.taskId
        }))
        const guard = { before: await x.read(date), session: 'e2e' }
        await (list.length ? real.log(null, { date, workLogs: list }, guard) : real.del(null, date, guard))
      }
      x.all = async () => {
        const out: any = {}
        for (const date of all) out[date] = (await x.read(date)).map((r: any) => [r.taskId, r.from, r.to, r.comment].join(' '))
        return out
      }
      // An empty month, or nine hours on every workday except the days under test. The window reads this month right after
      // its start and keeps it, so what HRS has from the beginning is given here (held) and not written with web().
      for (const date of all) await x.put(date, x.held[date] ?? (fullDays.includes(date) ? [{ taskId: 103, from: '09:00', to: '18:00', comment: 'Regular day' }] : []))
      // On some dates the test world has a report of its own today, and the app copies it to the team by itself.
      await x.put(today, x.held[today] ?? [])
      x.webWrites = 0

      // As in the real app: the key comes from the cookie, so it stays the same when HRS has ended the sign-in.
      mock('hrs:getSessionKey', () => x.session)
      mock('hrs:checkSession', () => x.signedIn)
      // The saved user is signed in again by the app itself, with a new session key.
      mock('hrs:autoLogin', async () => { x.autoLogins = (x.autoLogins ?? 0) + 1; await wait(300); if (x.renew) { x.signedIn = true; x.session = x.renew } return x.signedIn })
      // The HRS window in which somebody signs in by hand. Nothing real is opened.
      mock('hrs:connectViaAdminLogin', async () => { x.handLogins = (x.handLogins ?? 0) + 1; await wait(300); x.signedIn = true; x.session = 'byhand-' + x.handLogins; return true })
      mock('hrs:getCredentials', () => ({ username: x.user || null, hasPassword: !!x.user, passwordTemporary: false }))
      const preferences = handlers.get('app:getPreferences')!
      ipcMain.removeHandler('app:getPreferences')
      ipcMain.handle('app:getPreferences', async (...a) => ({ ...await preferences(...a), autoLoginEnabled: !!x.user }))
      mock('hrs:getWorkLogs', async (date?: string, anew?: boolean) => {
        if (!x.signedIn) throw Error('AUTH_REQUIRED')
        if (!date || !x.noTimes) return tasks
        if (anew) x.details.push(date)
        await wait(x.dayPause)
        if (x.noDays) throw Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503')
        const rows = await x.read(date)
        return tasks.map(t => ({ ...t, reports: rows.filter((r: any) => Number(r.taskId) === t.taskId)
          .map(({ from, to, hours_HHMM, comment }: any, i: number) => ({ id: i + 1, from, to, hours_HHMM, comment })) }))
      })
      mock('hrs:getEmployees', () => ({ source: 'none', hasEmployees: false, employees: [] }))
      mock('hrs:getReports', async (a: string, b: string) => {
        await wait(a === b ? x.dayPause : x.monthPause)
        if (!x.signedIn) throw Error('AUTH_REQUIRED')
        if (x.dayAway && a === b) throw Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503')
        if (x.monthFails && a !== b) throw Error('HRS did not answer (503).')
        const report = x.monthBehind && a !== b && x.months[a] || await real.reports(null, a, b)
        if (a !== b) x.months[a] = structuredClone(report)
        const list = report.days.map((d: any) => ({ ...d, minWorkLog: new Date(d.date + 'T12:00:00Z').getUTCDay() < 5 ? 9 : 0,
          reports: d.reports.map((r: any) => ({ ...names(r), ...(x.noTimes ? { from: undefined, to: undefined } : {}) })) }))
        return { ...report, days: list, weekend: 'Fri-Sat', closed_date: b }
      })
      const write = async (event: any, date: string, rows: any[], guard: any, done: (g: any) => Promise<any>) => {
        x.posts.push({ date, rows: rows.map((r: any) => [r.taskId, r.from, r.to, r.comment].join(' ')) })
        const mode = x.mode[date]
        await wait(x.pause)
        if (!x.signedIn) throw Error('AUTH_REQUIRED')
        if (guard.session !== x.session) throw Error('HRS session changed. Reload your reports.')
        if (mode === 'refuse') throw Error('HRS rejected the save (400).')
        // Somebody else saves this day after the app read it and before it writes.
        if (mode === 'between') { x.mode[date] = ''; await x.put(date, [{ taskId: 103, from: '16:00', to: '17:00', comment: 'Somebody else' }]) }
        if (mode === 'away') x.dayAway = true
        if (mode === 'lost' || mode === 'away') throw Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')
        const ok = await done({ ...guard, session: 'e2e' })
        if (mode === 'unclear') throw Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')
        return ok
      }
      ipcMain.removeHandler('hrs:logWork')
      ipcMain.handle('hrs:logWork', (event, payload, guard) => write(event, payload.date, payload.workLogs, guard, g => real.log(event, payload, g)))
      ipcMain.removeHandler('hrs:deleteLog')
      ipcMain.handle('hrs:deleteLog', (event, date, guard) => write(event, date, [], guard, g => real.del(event, date, g)))

      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => ({ phase: 'unsupported', engineBytes: 0, notice: false }))
      mock('meetings:run', async (o: any) => { while (x.syncHeld) await wait(50); const list = x.meetings.filter((k: any) => k.startTime.startsWith(o.month)); return { month: o.month, count: list.length, meetings: list } })

      const profile = { id: 'fixture-id', role: 'employee', display_name: 'Fixture', employee_id: 44, email: 'test@example.invalid' }
      mock('supabase:getStatus', () => ({ configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: profile.email, profile }))
      mock('supabase:getWorkReports', () => [])
      mock('supabase:prepareReportSync', () => 'snapshot')
      mock('supabase:syncWorkReports', async (p: any) => {
        if (x.sbFail.includes(p.startDate)) throw Error('Fixture sync offline')
        x.sync.push({ start: p.startDate, end: p.endDate, rows: p.rows.map((r: any) => ({ date: r.report_date, from: r.from_time, customer: r.customer, task: r.task_name, shared: r.shared_fictive_task_id, minutes: r.seconds / 60 })) })
        return { synced: p.rows.length }
      })
      // What the team server holds: per day the rows of the last snapshot that covers it.
      x.server = () => {
        const held: Record<string, any[]> = {}
        for (const s of x.sync) {
          for (const date of all) if (date >= s.start && date <= s.end) held[date] = []
          for (const r of s.rows) (held[r.date] ??= []).push(r)
        }
        return Object.values(held).flat()
      }
      mock('supabase:getProjectUsage', (q: any) => {
        const used = (x.usageBase[q.project] ?? 0) + x.server().filter((r: any) => r.customer === q.customer).reduce((n: number, r: any) => n + r.minutes, 0) * 60
        return { ...q, usedSeconds: used, contributorCount: 1, employees: [{ employeeId: 44, employeeName: 'Fixture', seconds: used }] }
      })
      mock('supabase:reserveReportCapacity', (p: any) => { x.reserved.push(p); return 'hold-' + x.reserved.length })
      mock('supabase:releaseReportCapacity', (id: string) => { x.released.push(id); return true })
      mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, projectHours: x.projectHours, tasks: x.shared.map((t: any) => ({
        id: SHARED, shared: true, virtual: true, customerName: 'Acme Labs', projectName: 'Website revamp', name: 'Launch page', jiraIssueKey: 'DEMO-7',
        hrsTaskIds: ['101'], assignedEmployees: [], plannedHours: null, cappedHours: null, projectCappedHours: null, status: 'in_progress',
        dependencies: [], createdAt: '2025-01-01T00:00:00Z', ...t })) }))
      mock('supabase:startSharedFictiveTask', (p: any) => {
        x.starts.push([p.id, p.date])
        if (x.startsFail) throw Error('fetch failed')
        const task = x.shared.find((t: any) => (t.id ?? SHARED) === p.id)
        if (task.createdAt.slice(0, 10) > p.date) task.createdAt = p.date + 'T10:00:00Z'
        return { createdAt: task.createdAt }
      })
      mock('supabase:setSharedCap', async (p: any) => {
        x.caps.push(p)
        await wait(100)
        if (x.capFails) throw Error(x.capFails)
        for (const t of x.shared) if (p.taskId ? (t.id ?? SHARED) === p.taskId : (t.projectName ?? 'Website revamp') === p.project) Object.assign(t, p.taskId ? { cappedHours: p.hours } : { projectCappedHours: p.hours })
        for (const set of x.projectHours) if (!p.taskId && set.projectName === p.project) set.hours = p.hours
        return true
      })
      mock('supabase:getSharedFictiveTaskUsage', (q: any) => (q.taskIds ?? q).map((taskId: string) => {
        const seconds = (x.usageBase[taskId] ?? 0) + x.server().filter((r: any) => r.shared === taskId).reduce((n: number, r: any) => n + r.minutes, 0) * 60
        return { taskId, usedSeconds: seconds, contributorCount: 1, employees: [{ employeeId: 44, employeeName: 'Fixture', seconds }] }
      }))

      // jiraDown: what every call to Jira answers instead, jiraRefuse: only this kind of change. The user is 'me'.
      const jiraUp = () => { if (x.jiraDown) throw Error(x.jiraDown) }
      const jira = (kind: string, p: any) => { x.jira.push({ kind, ...p }); jiraUp(); if (x.jiraRefuse?.[kind]) throw Error(x.jiraRefuse[kind]); if (x.jiraFail.some((d: string) => String(p.started ?? '').startsWith(d))) throw Error('Jira fixture offline') }
      mock('jira:getStatus', () => ({ configured: true, hasCredentials: true, baseUrl: 'https://jira.example.invalid', email: 'me@example.invalid' }))
      mock('jira:getMappings', () => x.mapped ?? {})
      mock('jira:getIssueWorklogs', (issue: string, own?: boolean) => { jiraUp(); return x.worklogs.filter((w: any) => w.issueKey === issue && (!own || w.authorId === 'me')) })
      mock('jira:findWorklogsForDate', (date: string) => { jiraUp(); return { worklogs: x.worklogs.filter((w: any) => w.authorId === 'me' && w.started.startsWith(date)), partial: false } })
      mock('jira:addWorklog', (p: any) => { jira('add', p); const w = { id: String(9100 + x.jira.length), authorId: 'me', ...p }; x.worklogs.push(w); return w })
      mock('jira:updateWorklog', (p: any) => { jira('update', p); const { seconds, comment, started } = p; Object.assign(x.worklogs.find((w: any) => w.id === p.worklogId) ?? {}, { seconds, comment, ...(started ? { started } : {}) }); return true })
      mock('jira:canDeleteWorklog', (p: any) => { jiraUp(); if (/JIRA 403/.test(x.jiraRefuse?.delete)) throw Error('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: ' + p.issueKey); return x.worklogs.some((w: any) => w.id === p.worklogId) })
      mock('jira:deleteWorklog', (p: any) => { jira('delete', p); x.worklogs = x.worklogs.filter((w: any) => w.id !== p.worklogId); return true })
      mock('slack:getStatus', () => ({ configured: x.slackOn, hasToken: x.slackOn, accountScope: 'fixture',
        mappings: x.slackOn ? { 'Acme Labs': { customerName: 'Acme Labs', channelId: 'fixture-channel', channelName: 'fixture' } } : {} }))
      mock('slack:postCustomerUpdate', (p: any) => { x.slack.push(p); return x.slackFail ? { posted: false, reason: 'fixture offline' } : { posted: true } })
    }, { values, all: workdays, fullDays: full ? workdays.filter(d => !(seed.gaps ?? days.slice(0, 2)).includes(d)) : [], today: dayjs().format('YYYY-MM-DD'), SHARED })
    await page.reload()
    await page.evaluate(() => {
      window.confirm = () => true
      return window.hrs.setTrayPinned(true)
    })
    await body({
      app, page,
      get: () => app.evaluate(() => JSON.parse(JSON.stringify((globalThis as any).fixture))),
      set: patch => app.evaluate((_e, next) => { Object.assign((globalThis as any).fixture, next) }, patch),
      web: (date, rows) => app.evaluate(async (_e, { date, rows }) => { await (globalThis as any).fixture.put(date, rows) }, { date, rows }),
      hours: () => app.evaluate(() => (globalThis as any).fixture.all())
    })
  } finally {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  }
}

export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: true })
export const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
export const smart = (page: Page) => page.getByRole('region', { name: 'Smart Log', exact: true })
export const opener = (page: Page) => button(page, 'Open Smart Log')
export async function lastMonth(page: Page) {
  await button(page, 'Previous month').click()
  await expect(page.locator('.tray-month-label')).toHaveText(month.format('MMMM YYYY'))
}
export const day = (page: Page, date: string) => page.locator('button.tray-day-button:not(.is-outside)')
  .filter({ has: page.locator('.tray-day-number', { hasText: new RegExp(`^${dayjs(date).date()}$`) }) })
export async function pickDay(page: Page, date: string) {
  if (!(await day(page, date).isVisible())) await button(page, 'Whole month').click()
  await day(page, date).click()
  await expect(day(page, date)).toHaveClass(/is-selected/)
}
export async function chooseTask(page: Page, text: string) {
  const select = smart(page).locator('.sbp-pick select').first()
  const value = await select.locator('option', { hasText: text }).first().getAttribute('value')
  await select.selectOption(value!)
}
export async function preview(page: Page, sentence: string) {
  if (await opener(page).isVisible()) await opener(page).click()
  await page.getByLabel('Describe work').fill(sentence)
  await smart(page).getByRole('button', { name: 'Preview', exact: true }).click()
}
