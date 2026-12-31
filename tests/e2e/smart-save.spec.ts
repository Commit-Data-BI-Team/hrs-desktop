import { expect, test, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import dayjs from 'dayjs'
import { niceDate } from '../../src/niceDates'

// What was typed and what is being saved in Smart Log must outlive every change of screen: another tab, a hidden
// window, another calendar day, the manual form, or Supabase that connects again. Customers and people are invented.

// Five workdays, Sunday to Thursday, in the middle of the previous month: never today, on any day of the year.
const sunday = Array.from({ length: 7 }, (_, i) => dayjs().subtract(1, 'month').date(8 + i)).find(d => d.day() === 0)!
const days = Array.from({ length: 5 }, (_, i) => sunday.add(i, 'day').format('YYYY-MM-DD'))
const FIVE = `Acme 9-12 from ${days[0]} to ${days[4]}`

type Fake = {
  /** Reports per day, as HRS would return them. */
  saved: Record<string, { taskId: number; from: string; to: string; comment: string; hours_HHMM?: string }[]>
  /** Every request to write a day, in order. */
  sent: string[]
  pause: number
  unclear: string
  refused: string
  /** The HRS session key of this sign-in, and the saved user that the app signs in by itself. */
  session: string
  user: string
  /** Whom HRS names for a sign-in. */
  people: Record<string, string>
  offline: boolean
  /** The team also has a shared task, which only exists while Supabase is signed in, and how long its list takes. */
  shared: boolean
  slow: number
  /** HRS gives no answer for this day until another one stands here. */
  late: string
}

async function run(body: (ctx: {
  app: ElectronApplication
  page: Page
  fake: () => Promise<Fake>
  set: (patch: Partial<Fake>) => Promise<void>
}) => Promise<void>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'hrs-smart-save-'))
  const app = await electron.launch({
    args: ['.', '--user-data-dir=' + dir],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', HRS_SPRINT_E2E_ROLE: 'manager', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await app.evaluate(({ ipcMain }) => {
      const x: Fake = { saved: {}, sent: [], pause: 0, unclear: '', refused: '', session: 'first-sign-in', user: '', people: { 'first-sign-in': 'dana' }, offline: false, shared: false, slow: 0, late: '' }
      Object.assign(globalThis, { fake: x })
      const mock = (name: string, f: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, (_event, ...args) => f(...args))
      }
      const tasks = [
        { taskId: 101, taskName: 'Design sync', customerName: 'Acme Labs', projectName: 'Website revamp' },
        { taskId: 102, taskName: 'Triage', customerName: 'Northwind', projectName: 'Core platform' }
      ].map(t => ({ ...t, projectInstance: t.projectName, reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true }))
      const key = (date: unknown) => String(date ?? '').slice(0, 10)
      mock('hrs:getSessionKey', () => x.session)
      mock('hrs:getSessionUser', (session: string) => (session === x.session && x.people[session]) || '')
      mock('hrs:getCredentials', () => ({ username: x.user || null, hasPassword: !!x.user, passwordTemporary: false }))
      const preferences = (ipcMain as any)._invokeHandlers.get('app:getPreferences')
      ipcMain.removeHandler('app:getPreferences')
      ipcMain.handle('app:getPreferences', async (...args) => ({ ...await preferences(...args), autoLoginEnabled: !!x.user }))
      mock('hrs:getWorkLogs', date => tasks.map(t => ({
        ...t, reports: (x.saved[key(date)] ?? []).filter(r => r.taskId === t.taskId).map((r, i) => ({ id: i + 1, hours: 1, ...r }))
      })))
      mock('hrs:getReports', async (from: string, to: string) => {
        while (from === to && x.late === from) await new Promise(done => setTimeout(done, 50))
        const list = []
        for (let t = Date.parse(key(from)); t <= Date.parse(key(to)); t += 864e5) {
          const date = new Date(t).toISOString().slice(0, 10), weekend = new Date(t).getUTCDay() > 4
          list.push({ date, isHoliday: false, minWorkLog: weekend ? 0 : 9, reports: x.saved[date] ?? [] })
        }
        return { days: list, weekend: 'Fri-Sat', totalDays: list.length, totalHours: 0, totalHoursNeeded: 180, closed_date: to }
      })
      mock('hrs:logWork', async ({ date, workLogs }) => {
        x.sent.push(date)
        await new Promise(done => setTimeout(done, x.pause))
        if (x.refused === date) throw Error('The day is closed')
        x.saved[date] = workLogs.map((row: any) => ({ ...row, ...tasks.find(t => t.taskId === Number(row.taskId)) }))
        if (x.unclear === date) throw Error('HRS_PENDING_VERIFICATION: No answer from HRS.')
        return true
      })
      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => ({ phase: 'unsupported', engineBytes: 0, notice: false }))
      mock('meetings:run', () => ({ month: '', count: 0, meetings: [] }))
      mock('jira:findWorklogsForDate', () => ({ worklogs: [], partial: false }))
      const person = { id: 'fixture-id', role: 'manager', display_name: 'Fixture', employee_id: 44, email: 'test@example.invalid' }
      mock('supabase:getStatus', () => ({
        configured: true, hasPublishableKey: true, url: 'https://example.invalid',
        email: x.offline ? null : person.email, profile: x.offline ? null : person
      }))
      mock('supabase:signIn', () => true)
      mock('supabase:getWorkReports', () => [])
      mock('supabase:getSharedFictiveTasks', () => new Promise(done => setTimeout(done, x.slow)).then(() => ({ available: true, globalHoursAvailable: true, tasks: x.shared ? [{
        id: '00000000-0000-4000-8000-000000000001', shared: true, virtual: true, customerName: 'Acme Labs', projectName: 'Website revamp',
        name: 'Launch page', jiraIssueKey: 'VDA-147', hrsTaskIds: ['101'], assignedEmployees: [], plannedHours: null, cappedHours: null,
        projectCappedHours: null, status: 'in_progress', dependencies: [], createdAt: '2025-01-01T00:00:00Z'
      }] : [] })))
      mock('supabase:getSharedFictiveTaskUsage', () => [])
      mock('supabase:reserveReportCapacity', () => null)
      mock('supabase:prepareReportSync', () => 'snapshot')
      mock('supabase:syncWorkReports', ({ rows }) => ({ synced: rows.length }))
      mock('supabase:getProjectUsage', query => ({ ...query, usedSeconds: 0, contributorCount: 0, employees: [] }))
    })
    await page.reload()
    await page.evaluate(() => {
      window.confirm = () => true
      return window.hrs.setTrayPinned(true)
    })
    await lastMonth(page)
    await body({
      app, page,
      fake: () => app.evaluate(() => (globalThis as any).fake),
      set: patch => app.evaluate((_electron, next) => { Object.assign((globalThis as any).fake, next) }, patch)
    })
  } finally {
    await app.close()
    await rm(dir, { recursive: true, force: true })
  }
}

async function lastMonth(page: Page) {
  await expect(tab(page, 'Log')).toBeVisible()
  await tab(page, 'Previous month').click()
  await expect(page.locator('.tray-month-label')).toHaveText(sunday.format('MMMM YYYY'))
}
const tab = (page: Page, name: string) =>
  page.getByRole(['Log', 'Team', 'My month', 'Sprint', 'Settings'].includes(name) ? 'tab' : 'button', { name, exact: true })
const panel = (page: Page) => page.getByRole('region', { name: 'Smart Log', exact: true })
const text = (page: Page) => page.getByLabel('Describe work')
const opener = (page: Page) => page.getByRole('button', { name: 'Open Smart Log' })
const day = (page: Page, date: string) => page.locator('button.tray-day-button:not(.is-outside)')
  .filter({ has: page.locator('.tray-day-number', { hasText: new RegExp(`^${dayjs(date).date()}$`) }) })
async function pickDay(page: Page, date: string) {
  // While something is written the calendar shows one week.
  if (!(await day(page, date).isVisible())) await tab(page, 'Whole month').click()
  await day(page, date).click()
  await expect(day(page, date)).toHaveClass(/is-selected/)
}

/** The app starts again, for example to read shared tasks at sign-in. */
async function reopen(page: Page) {
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await lastMonth(page)
}
async function refresh(page: Page, set: (patch: Partial<Fake>) => Promise<void>, offline: boolean) {
  await set({ offline })
  await tab(page, 'Settings').click()
  await page.getByRole('button', { name: /^Team data/ }).click()
  await tab(page, 'Refresh: team data').click()
  if (offline) await expect(page.getByLabel('Supabase e-mail', { exact: true })).toBeVisible()
  await expect(tab(page, 'Refresh: team data')).toHaveCount(offline ? 0 : 1)
  await tab(page, 'Log').click()
}
async function signIn(page: Page) {
  await tab(page, 'Settings').click()
  await page.getByRole('button', { name: /^Team data/ }).click()
  await page.getByRole('group', { name: 'Team data', exact: true }).getByLabel('Password', { exact: true }).fill('invented')
  await tab(page, 'Sign in').click()
  await expect(tab(page, 'Refresh: team data')).toBeVisible()
  await tab(page, 'Log').click()
}
async function preview(page: Page, sentence: string) {
  if (await opener(page).isVisible()) await opener(page).click()
  await text(page).fill(sentence)
  await panel(page).getByRole('button', { name: 'Preview', exact: true }).click()
}
async function hide(app: ElectronApplication, page: Page) {
  const win = await app.browserWindow(page)
  await page.evaluate(() => window.hrs.dismissTray())
  await expect.poll(() => win.evaluate(w => w.isVisible())).toBe(false)
}
async function show(app: ElectronApplication, page: Page) {
  const win = await app.browserWindow(page)
  await page.evaluate(() => window.hrs.openMainWindow())
  await expect.poll(() => win.evaluate(w => w.isVisible())).toBe(true)
}

for (const place of ['on the Log screen', 'on another tab', 'in a hidden window'] as const) {
  test(`a save of five days runs to its end ${place}`, async () => run(async ({ app, page, fake, set }) => {
    await set({ pause: 400 })
    await preview(page, FIVE)
    await expect(page.locator('.sbp-row')).toHaveCount(5)
    await tab(page, 'Log 5 reports').click()
    await expect.poll(async () => (await fake()).sent.length).toBeGreaterThan(0)

    if (place === 'on another tab') await tab(page, 'My month').click()
    if (place === 'in a hidden window') await hide(app, page)
    // It really was in the middle, and nothing of it is on screen any more.
    expect((await fake()).sent.length).toBeLessThan(5)
    if (place === 'on another tab') await expect(page.locator('.sbp-row').first()).toBeHidden()

    await expect.poll(async () => Object.keys((await fake()).saved).sort(), { timeout: 20_000 }).toEqual(days)
    if (place === 'on another tab') await tab(page, 'Log').click()
    if (place === 'in a hidden window') await show(app, page)
    const result = page.getByText('All 5 reports saved.', { exact: true })
    await expect(result).toBeInViewport()
    await expect(page.locator('.sbp-tag')).toHaveText(Array(5).fill('saved'))
    // Every day once, in order, with the reviewed task and hours.
    const { sent, saved } = await fake()
    expect(sent).toEqual(days)
    for (const date of days) expect(saved[date].map(r => [Number(r.taskId), r.from, r.to])).toEqual([[101, '09:00', '12:00']])
    // A finished list cannot be sent again.
    await expect(tab(page, 'Log 5 reports')).toHaveCount(0)
    await expect(text(page)).toHaveValue('')
  }))
}

test('three hours on full days are saved inside the day, over the same customer and over another one', async () => run(async ({ page, fake, set }) => {
  const held = (taskId: number, from: string, to: string, hours_HHMM: string) => ({ taskId, from, to, hours_HHMM, comment: 'earlier work' })
  const full = [[held(101, '09:00', '18:00', '09:00')], [held(102, '09:00', '18:00', '09:00')], [held(101, '09:00', '13:00', '04:00'), held(102, '13:00', '17:00', '04:00')]]
  await set({ saved: Object.fromEntries(full.map((reports, i) => [days[i], reports])) })
  await preview(page, `Acme 3 hours each day from ${days[0]} to ${days[2]}, slides`)
  await expect(page.locator('.sbp-row')).toHaveCount(3)
  await expect(page.locator('.sbp-tag')).toHaveText(['overlaps the same task', 'overlaps other work', 'overlaps other work'])
  await tab(page, 'Log 3 reports').click()
  await expect(page.getByText('All 3 reports saved.', { exact: true })).toBeVisible({ timeout: 20_000 })
  const { saved, sent } = await fake(), hour = (time: string) => Number(time.slice(0, 2)) + Number(time.slice(3)) / 60
  expect(sent).toEqual(days.slice(0, 3))
  full.forEach((reports, i) => {
    const rows = saved[days[i]].map(({ taskId, from, to, comment }) => ({ taskId: Number(taskId), from, to, comment }))
    // What was there is still there, and the new report is three hours of the working day.
    for (const { taskId, from, to, comment } of reports) expect(rows).toContainEqual({ taskId, from, to, comment })
    const [added, ...none] = rows.filter(row => row.comment === 'slides')
    expect([added.taskId, hour(added.to) - hour(added.from), none.length, rows.length]).toEqual([101, 3, 0, reports.length + 1])
    expect(hour(added.from)).toBeGreaterThanOrEqual(9)
    expect(hour(added.to)).toBeLessThanOrEqual(18)
  })
  // Rather over another customer than over its own report.
  expect(saved[days[2]].find(row => row.comment === 'slides')).toMatchObject({ from: '15:00', to: '18:00' })
}))

test('one hour more for a report until six is saved inside the day, and not over the other report of its task', async () => run(async ({ page, fake, set }) => {
  const earlier = { taskId: 101, from: '14:00', to: '15:00', hours_HHMM: '01:00', comment: 'earlier work' }
  await set({ saved: { [days[0]]: [earlier] } })
  await preview(page, `${days[0]} Acme 15-18, slides`)
  await expect(panel(page).getByLabel('End', { exact: true })).toHaveValue('18:00')
  const change = panel(page).getByLabel('Change it')
  await change.fill('add an hour')
  await change.press('Enter')
  await expect(page.locator('.sbp-row')).toHaveCount(1)
  await expect(page.locator('.sbp-tag')).toHaveText(['has reports'])
  await panel(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(page.getByText('1 report saved.', { exact: true })).toBeVisible({ timeout: 20_000 })
  const [added] = (await fake()).saved[days[0]].filter(row => row.comment === 'slides')
  // Four free hours are left in front of the other one.
  expect(added.from >= '09:00' && added.to <= '14:00', JSON.stringify(added)).toBe(true)
  expect(dayjs(`${days[0]}T${added.to}`).diff(`${days[0]}T${added.from}`, 'minute')).toBe(240)
}))

test('text and draft survive another tab, a hidden window, a calendar day and the manual report', async () => run(async ({ app, page, fake }) => {
  const sentence = `${days[1]} Acme 9-11, prepared slides`
  const kept = async () => {
    await expect(text(page)).toHaveValue(sentence)
    await expect(panel(page).getByLabel('Date', { exact: true })).toHaveValue(days[1])
    await expect(panel(page).getByLabel('End', { exact: true })).toHaveValue('11:30')
    await expect(panel(page).getByLabel('Draft comment')).toHaveValue('Prepared two decks')
    await expect(panel(page).locator('select option:checked')).toContainText('Design sync')
  }
  // The calendar may show only the week of the selected day while Smart Log is open, so it starts in this week.
  await pickDay(page, days[0])
  await preview(page, sentence)
  // Details that were changed by hand belong to the draft too.
  await panel(page).getByLabel('End', { exact: true }).fill('11:30')
  await panel(page).getByLabel('Draft comment').fill('Prepared two decks')
  await kept()
  // What the day will have, against the HRS minimum, and all of it without scrolling.
  await expect(panel(page)).toContainText(`${niceDate(days[1])} will have 2:30 of 9:00`)
  expect((await panel(page).boundingBox())!.height).toBeLessThanOrEqual(420)
  expect(await panel(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)

  await tab(page, 'My month').click()
  await expect(panel(page)).toBeHidden()
  await tab(page, 'Log').click()
  await kept()

  await hide(app, page)
  await show(app, page)
  await kept()

  // The calendar shows the week of the draft and outlines its day, until another day is chosen.
  await expect(day(page, days[1])).toHaveClass(/is-selected/)
  await expect(page.locator('.quick-report-day')).toContainText(dayjs(days[1]).format('ddd D MMM'))
  await pickDay(page, days[3])
  await expect(day(page, days[1])).not.toHaveClass(/is-selected/)
  await kept()

  // The manual form takes its place; the closed line shows that something waits inside.
  await tab(page, 'Manual report').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(opener(page)).toContainText('prepared slides')
  await opener(page).click()
  await kept()

  // Only the × discards it. For a minute it can be taken back.
  await page.getByRole('button', { name: 'Close Smart Log' }).click()
  await expect(opener(page)).toContainText('Text cleared.')
  await opener(page).click()
  await expect(text(page)).toHaveValue('')
  await expect(panel(page).getByLabel('Draft comment')).toHaveCount(0)
  expect((await fake()).sent).toEqual([])
}))

test('a sentence without a date means the day selected when it is previewed, and then keeps that day', async () => run(async ({ page, set }) => {
  const date = panel(page).getByLabel('Date', { exact: true })
  await pickDay(page, days[0])
  await opener(page).click()
  await text(page).fill('Acme 9-11, prepared slides')
  // The calendar is moved before the preview: the text stays and the hint names the new day.
  await pickDay(page, days[2])
  await expect(text(page)).toHaveValue('Acme 9-11, prepared slides')
  await expect(panel(page)).toContainText(`Without a date: ${dayjs(days[2]).format('ddd D MMM')}`)
  await panel(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(date).toHaveValue(days[2])
  // Moved after the preview: the draft is not touched.
  await pickDay(page, days[4])
  await expect(date).toHaveValue(days[2])
  await expect(panel(page).getByLabel('Draft comment')).toHaveValue('prepared slides')
  // The next sentence belongs to the day that is selected now.
  await text(page).fill('Acme 13-14, follow up')
  await panel(page).getByRole('button', { name: 'Preview', exact: true }).click()
  await expect(date).toHaveValue(days[4])
  await expect(panel(page)).toContainText('will have 1:00 of 9:00')
  // A day of a month that is not on screen is asked for.
  const before = dayjs(days[4]).subtract(1, 'month').format('YYYY-MM-DD')
  await date.fill(before)
  await expect(panel(page)).toContainText(`${niceDate(before)} will have 1:00`)
  // Without an answer nothing is said, and one that comes late does not stand beside another day.
  const late = dayjs(before).add(1, 'day').format('YYYY-MM-DD')
  await set({ late, saved: { [late]: [{ taskId: 102, from: '08:00', to: '12:00', hours_HHMM: '04:00', comment: 'mail' }] } })
  await date.fill(late)
  await expect(panel(page)).not.toContainText('will have')
  await date.fill(before)
  await expect(panel(page)).toContainText(`${niceDate(before)} will have 1:00`)
  await set({ late: '' })
  await page.waitForTimeout(300)
  await expect(panel(page)).toContainText(`${niceDate(before)} will have 1:00`)
  await date.fill(late)
  await expect(panel(page)).toContainText(`${niceDate(late)} will have 5:00`)
}))

test('a second click never sends a second report', async () => run(async ({ page, fake, set }) => {
  await set({ pause: 300 })
  await preview(page, `${days[0]} Acme 9-11, prepared slides`)
  const log = panel(page).getByRole('button', { name: 'Log work', exact: true })
  await expect(log).toBeEnabled()
  // Two clicks in one go, faster than anything can be drawn.
  await log.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  await expect(panel(page).getByText('Report saved.')).toBeVisible()
  await preview(page, `Acme 9-12 from ${days[1]} to ${days[2]}`)
  const both = tab(page, 'Log 2 reports')
  await expect(both).toBeEnabled()
  await both.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
  // Leaving and coming back in the middle does not start it again either.
  await tab(page, 'My month').click()
  await tab(page, 'Log').click()
  await expect(page.getByText('All 2 reports saved.')).toBeVisible()
  expect((await fake()).sent).toEqual(days.slice(0, 3))
}))

test('a lost answer stops the save on another tab until HRS says what it has, and only the days that were never sent go on', async () => run(async ({ page, fake, set }) => {
  await set({ pause: 300, unclear: days[2] })
  await preview(page, FIVE)
  await tab(page, 'Log 5 reports').click()
  await tab(page, 'My month').click()
  await expect.poll(async () => (await fake()).sent, { timeout: 15_000 }).toEqual(days.slice(0, 3))
  await tab(page, 'Log').click()
  const tags = page.locator('.sbp-tag'), note = page.locator('.sbp-note')
  await expect(tags).toHaveText(['saved', 'saved', 'saved', 'not sent', 'not sent'])
  await expect(note).toContainText(`HRS saved the report of ${niceDate(days[2])}. Saved 3 of 5`)
  await expect(page.getByText(/All \d reports saved/)).toHaveCount(0)
  // The sentence stays, because it is not done.
  await expect(text(page)).toHaveValue(FIVE)

  await set({ unclear: '' })
  await tab(page, 'Continue with 2 left').click()
  await expect(page.locator('.sbp-row')).toHaveCount(2)
  await tab(page, 'Log 2 reports').click()
  await expect(note).toHaveText('All 2 reports saved.')
  expect((await fake()).sent).toEqual(days)

  // The day is free: another report goes through.
  await tab(page, 'Back to text').click()
  await preview(page, `${days[2]} Acme 13-14, follow up`)
  await panel(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(panel(page)).toContainText('Report saved.')
  expect((await fake()).sent).toEqual([...days, days[2]])
}))

test('a refused day stops the save and says which days are done', async () => run(async ({ page, fake, set }) => {
  await set({ refused: days[1] })
  await preview(page, FIVE)
  await tab(page, 'Log 5 reports').click()
  await expect(page.locator('.sbp-tag')).toHaveText(['saved', 'not saved', 'not sent', 'not sent', 'not sent'])
  await expect(page.locator('.sbp-note')).toContainText('The day is closed')
  await expect(page.locator('.sbp-note')).toContainText('Saved 1 of 5')
  await set({ refused: '' })
  await tab(page, 'Continue with 4 left').click()
  await tab(page, 'Log 4 reports').click()
  await expect(page.locator('.sbp-note')).toHaveText('All 4 reports saved.')
  const { sent, saved } = await fake()
  expect(Object.keys(saved).sort()).toEqual(days)
  expect(sent).toEqual([days[0], days[1], ...days.slice(1)])
}))

test('another HRS account stops the save before the next report and leaves nothing behind', async () => run(async ({ page, fake, set }) => {
  await set({ pause: 500 })
  await preview(page, FIVE)
  await tab(page, 'Log 5 reports').click()
  await expect.poll(async () => (await fake()).sent.length).toBe(2)
  await set({ session: 'second-sign-in', people: { 'first-sign-in': 'dana', 'second-sign-in': 'noam' } })
  await expect(opener(page)).toBeVisible({ timeout: 15_000 })
  // The day that was already on its way ends; no other one follows, however long one waits.
  await page.waitForTimeout(2500)
  expect((await fake()).sent).toEqual(days.slice(0, 2))
  await opener(page).click()
  await expect(text(page)).toHaveValue('')
  await expect(page.locator('.sbp-row')).toHaveCount(0)
  await expect(panel(page).getByRole('alert')).toContainText('The HRS account changed')
  await expect(panel(page)).not.toContainText('Acme')
}))

test('the × only hides a running save, and the closed line tells how it goes', async () => run(async ({ page, fake, set }) => {
  await set({ pause: 500 })
  await preview(page, FIVE)
  await tab(page, 'Log 5 reports').click()
  await expect.poll(async () => (await fake()).sent.length).toBe(2)
  await page.getByRole('button', { name: 'Close Smart Log' }).click()
  await expect(opener(page)).toContainText(/Saving [2-5] of 5…/)
  await expect(opener(page)).toContainText('5 reports saved', { timeout: 40_000 })
  await opener(page).click()
  await expect(page.locator('.sbp-tag')).toHaveText(Array(5).fill('saved'))
  await expect(page.getByText('All 5 reports saved.', { exact: true })).toBeInViewport()
  expect((await fake()).sent).toEqual(days)
  // Closed again, it is done with.
  await page.getByRole('button', { name: 'Close Smart Log' }).click()
  await expect(opener(page)).toContainText('What did you do?')
}))

test('a save waits for shared tasks that are gone until Supabase is signed in again', async () => run(async ({ page, fake, set }) => {
  await set({ shared: true, pause: 1200 })
  await reopen(page)
  await preview(page, `Acme Launch page 9-12 from ${days[0]} to ${days[4]}`)
  await expect(page.locator('.sbp-row').first()).toContainText('Launch page')
  await tab(page, 'Log 5 reports').click()
  await expect.poll(async () => (await fake()).sent.length).toBeGreaterThan(0)
  await refresh(page, set, true)
  const reached = (await fake()).sent.length
  expect(reached).toBeLessThan(5)
  await page.waitForTimeout(1500)
  // At most the one report that was on its way already.
  expect((await fake()).sent.length).toBeLessThanOrEqual(reached + 1)
  await expect(page.getByText(/Saving \d of 5…/)).toBeVisible()
  await set({ offline: false })
  await signIn(page)
  await expect(page.locator('.sbp-note')).toContainText('All 5 reports saved', { timeout: 20_000 })
  expect((await fake()).sent).toEqual(days)
}))

test('a save also waits while the shared tasks are still on their way, and a task that is really gone stops it', async () => run(async ({ page, fake, set }) => {
  const start = async () => {
    await set({ shared: true, pause: 1200, slow: 0, offline: false, saved: {}, sent: [] })
    await reopen(page)
    await preview(page, `Acme Launch page 9-12 from ${days[0]} to ${days[4]}`)
    await expect(page.locator('.sbp-row').first()).toContainText('Launch page')
    await tab(page, 'Log 5 reports').click()
    await expect.poll(async () => (await fake()).sent.length).toBeGreaterThan(0)
    await refresh(page, set, true)
    expect((await fake()).sent.length).toBeLessThan(5)
    await set({ pause: 0 })
  }
  await start()
  await set({ offline: false, slow: 3000 })
  await signIn(page)
  await expect(page.getByText(/Saving \d of 5…/)).toBeVisible()
  await expect(page.locator('.sbp-note')).toContainText('All 5 reports saved', { timeout: 20_000 })
  expect((await fake()).sent).toEqual(days)

  await start()
  await set({ offline: false, slow: 1000, shared: false })
  await signIn(page)
  await expect(page.locator('.sbp-note')).toContainText('This task or mission changed. Review the request again.', { timeout: 20_000 })
  const { sent } = await fake()
  expect(sent.length).toBeLessThan(5)
  expect(sent).toEqual(days.slice(0, sent.length))
}))

test('the same person signed in again by the app keeps the draft and can log it', async () => run(async ({ page, fake, set }) => {
  await set({ user: 'dana' })
  await reopen(page)
  const sentence = `${days[0]} Acme 9-11, prepared slides`
  await preview(page, sentence)
  await panel(page).getByLabel('End', { exact: true }).fill('11:30')
  // HRS signed the app out and the app signed in again: a new session key for the same saved user.
  await set({ session: 'second-sign-in' })
  await tab(page, 'My month').click()
  await tab(page, 'Log').click()
  await expect(text(page)).toHaveValue(sentence)
  await expect(panel(page).getByLabel('End', { exact: true })).toHaveValue('11:30')
  await panel(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(panel(page).getByText('Report saved.')).toBeVisible()
  expect((await fake()).saved[days[0]].map(r => [r.from, r.to])).toEqual([['09:00', '11:30']])
}))

test('Supabase that signs out or reconnects neither wipes a draft nor stops a save', async () => run(async ({ page, fake, set }) => {
  const sentence = `${days[0]} Acme 9-11, prepared slides`
  await preview(page, sentence)
  await panel(page).getByLabel('End', { exact: true }).fill('11:30')
  await refresh(page, set, true)
  await expect(text(page)).toHaveValue(sentence)
  await expect(panel(page).getByLabel('End', { exact: true })).toHaveValue('11:30')
  await set({ offline: false, pause: 400 })
  await reopen(page)
  await preview(page, FIVE)
  await tab(page, 'Log 5 reports').click()
  await refresh(page, set, true)
  await expect.poll(async () => (await fake()).sent, { timeout: 20_000 }).toEqual(days)
  await expect(page.locator('.sbp-note')).toContainText('All 5 reports saved')
}))
