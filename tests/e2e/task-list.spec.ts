import { expect, test, type Page } from '@playwright/test'
import * as XLSX from 'xlsx'
import { addTasks, tasksOf } from '../../src/pastTasks'
import { button, day, opener, preview, run, smart, tab, type Ctx } from './saving-app'
import { hiddenTest } from './hidden-screens'

// The tasks that HRS lists: read again while the app runs, and remembered for the hours of tasks that are closed by now.
type Task = [id: number, name: string, customer: string, project: string]
const ACME: Task = [101, 'Design sync', 'Acme Labs', 'Website revamp'], KICKOFF: Task = [104, 'Kickoff', 'Orchid Labs', 'Portal']
const OLD: Task = [90, 'Web 2026 A', 'Acme Labs', 'Website revamp'], INTERNAL: Task = [91, 'Learning 2026', 'Commit', 'Learning']

/** What HRS answers from now on. `history` holds [task id, hours] per day, `past` the tasks that it lists for the days of an earlier month. */
type Desk = {
  tasks: Task[]; names: Task[]; history: Record<string, [number, number][]>; past: Record<string, Task[]>
  away: boolean; pastAway: boolean; pastWait: number; lists: string[]; files: string[]; rows: object[]; goals: object[]
}
const desk = ({ app }: Ctx, patch: Partial<Desk>) => app.evaluate(({ ipcMain }, patch) => {
  const x = (globalThis as any).fixture, first = !x.desk
  const d: Desk = x.desk ??= { tasks: [], names: [], history: {}, past: {}, away: false, pastAway: false, pastWait: 0, lists: [], files: [], rows: [], goals: [] }
  Object.assign(d, patch)
  if (!first) return
  const mock = (name: string, f: (...a: any[]) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...a) => f(...a)) }
  mock('hrs:getWorkLogs', async (date?: string) => {
    d.lists.push(date ?? 'today')
    if (date) await new Promise(done => setTimeout(done, d.pastWait))
    if (d.away || (date && d.pastAway)) throw Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503')
    return ((date && d.past[date.slice(0, 7)]) || d.tasks).map(([taskId, taskName, customerName, projectName]) =>
      ({ taskId, taskName, customerName, projectName, projectInstance: projectName, reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] }))
  })
  mock('hrs:getReports', (start: string, end: string) => {
    const days = [], time = (hours: number) => `${String(hours).padStart(2, '0')}:00`
    for (let ms = Date.parse(start); ms <= Date.parse(end); ms += 864e5) {
      const date = new Date(ms).toISOString().slice(0, 10)
      let from = 9
      const reports = (d.history[date] ?? []).map(([taskId, hours]) => {
        const name = d.names.find(task => task[0] === taskId)?.[1] ?? `Task ${taskId}`
        return { taskId, taskName: name, projectInstance: name, hours_HHMM: time(hours), comment: 'Regular work', reporting_from: 'OFFICE', from: time(from), to: time(from += hours) }
      })
      days.push({ date, reports, isHoliday: false, minWorkLog: new Date(ms).getUTCDay() > 4 ? 0 : 9 })
    }
    return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 0, closed_date: end }
  })
  mock('supabase:getWorkReports', (start: string) => d.rows.filter((row: any) => row.report_date.startsWith(start.slice(0, 7))))
  mock('supabase:getCommitments', () => ({ people: [], rows: d.goals }))
  mock('app:saveExport', (file: { content: string }) => { d.files.push(file.content); return '/tmp/export.xlsx' })
}, patch)
const lists = async (x: Ctx) => (await x.get()).desk.lists as string[]
const today = async (x: Ctx) => (await lists(x)).filter(date => date === 'today').length
async function open({ page }: Ctx, time: string) {
  await page.clock.install({ time: new Date(time) })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect(page.locator('.tray-month-label')).toBeVisible()
}
async function openAgain({ page, app }: Ctx, time: string) {
  await page.clock.setSystemTime(new Date(time))
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('app:trayOpened') })
}
const projects = async (page: Page) => {
  await page.locator('#manual-project').click()
  const names = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  return names.map(name => name.trim()).sort()
}
const month = (page: Page) => page.locator('.mm')
const row = (page: Page, name: string) => page.locator('.mm-row').filter({ has: page.locator('> button', { hasText: name }) }).first()
const inside = async (page: Page, name: string) => {
  const head = row(page, name).locator('> button')
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click()
  return row(page, name).locator('> .mm-body')
}
const dialog = (page: Page) => page.getByRole('dialog', { name: /^Export / })
/** Customer and project of every report in the file that was saved last. */
async function exported(x: Ctx) {
  const files = (await x.get()).desk.files as string[], book = XLSX.read(files.at(-1), { type: 'base64' })
  const [head, ...rows] = XLSX.utils.sheet_to_json<string[]>(book.Sheets['Detailed hours'], { header: 1 })
  const at = (name: string) => head.findIndex(title => title === name)
  // The last line is the total.
  return [...new Set(rows.slice(0, -1).map(item => `${item[at('Customer')]} / ${item[at('Project')]}`))].sort()
}
async function openExport(page: Page) {
  await button(page, 'Export detailed XLSX report').click()
  await expect(dialog(page)).toBeVisible()
}
async function save(page: Page) {
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog(page)).toBeHidden()
}
/** November: 18 days on a customer's task and 4 internal ones, both closed since. December: the task that is open now. */
const workdays = (from: string, to: string) => {
  const list: string[] = []
  for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 864e5) if (new Date(ms).getUTCDay() < 5) list.push(new Date(ms).toISOString().slice(0, 10))
  return list
}
const closed: Partial<Desk> = {
  tasks: [ACME], names: [ACME, OLD, INTERNAL], past: { '2026-11': [OLD, INTERNAL] },
  history: {
    ...Object.fromEntries(workdays('2026-11-01', '2026-11-30').map(date => [date, [[new Date(date).getUTCDay() === 4 ? 91 : 90, 9]]])),
    ...Object.fromEntries(workdays('2026-12-01', '2026-12-27').map(date => [date, [[101, 9]]]))
  }
}

test('a task that HRS gives while the app runs is there at the next opening, and a failed read keeps the list', async () => run({}, async x => {
  const { page } = x
  await desk(x, { tasks: [ACME], names: [ACME, KICKOFF], history: { '2026-12-27': [[101, 9]] } })
  await open(x, '2026-12-28T10:00:00')
  await button(page, 'Manual report').click()
  await expect.poll(() => projects(page)).toEqual(['Website revamp'])
  await button(page, 'Manual report').click()
  await desk(x, { tasks: [ACME, KICKOFF], history: { '2026-12-27': [[101, 9]], '2026-12-28': [[104, 3]] } })
  await openAgain(x, '2026-12-28T10:05:00')
  await button(page, 'Manual report').click()
  await expect.poll(() => projects(page)).toEqual(['Portal', 'Website revamp'])
  await preview(page, 'Orchid 15-16, planning')
  await expect(smart(page).getByLabel(/^Customer and task/).locator('option:checked')).toHaveText(/Orchid Labs.*Portal.*Kickoff/)
  await button(page, 'Close Smart Log').click()

  // HRS does not answer once: what can be reported stays, and nothing alarms.
  await desk(x, { away: true })
  const before = await today(x)
  await openAgain(x, '2026-12-28T10:10:00')
  await expect.poll(() => today(x)).toBeGreaterThan(before)
  await button(page, 'Manual report').click()
  expect(await projects(page)).toEqual(['Portal', 'Website revamp'])
  await expect(page.locator('.tray-no-tasks')).toHaveCount(0)
}))

hiddenTest('My month names the customer of a task that HRS gave since the start', async () => run({}, async x => {
  const { page } = x
  await desk(x, { tasks: [ACME], names: [ACME, KICKOFF], history: { '2026-12-27': [[101, 9]] } })
  await open(x, '2026-12-28T10:00:00')
  await tab(page, 'My month').click()
  await expect(month(page)).toContainText('1 day reported')
  await desk(x, { tasks: [ACME, KICKOFF], past: { '2026-12': [ACME] }, history: { '2026-12-27': [[101, 9]], '2026-12-28': [[104, 3]] } })
  await openAgain(x, '2026-12-28T10:15:00')
  await expect(await inside(page, 'Projects')).toContainText('Orchid Labs')
}))

test('the task list is read at an opening with another month on the screen', async () => run({}, async x => {
  const { page } = x
  await desk(x, { tasks: [ACME], names: [ACME, KICKOFF] })
  await open(x, '2026-12-28T18:00:00')
  await tab(page, 'Settings').click()
  await tab(page, 'Log').click()
  await button(page, 'Previous month').click()
  await expect(page.locator('.tray-month-label')).toHaveText('November 2026')
  await desk(x, { tasks: [ACME, KICKOFF] })
  await openAgain(x, '2026-12-28T18:10:00')
  await button(page, 'Manual report').click()
  await expect.poll(() => projects(page)).toEqual(['Portal', 'Website revamp'])
}))

test('the task list is read at midnight while the window is open', async () => run({}, async x => {
  const { page } = x
  await desk(x, { tasks: [ACME], names: [ACME, KICKOFF] })
  await open(x, '2026-12-28T23:59:30')
  await button(page, 'Manual report').click()
  await expect.poll(() => projects(page)).toEqual(['Website revamp'])
  await button(page, 'Manual report').click()
  await desk(x, { tasks: [ACME, KICKOFF] })
  await page.clock.runFor(120_000)
  await expect(page.locator('.quick-report-day strong')).toHaveText('Tue 29 Dec')
  await button(page, 'Manual report').click()
  await expect.poll(() => projects(page)).toEqual(['Portal', 'Website revamp'])
}))

hiddenTest('"Try again" in My month also reads the task list that is missing', async () => run({}, async x => {
  const { page } = x
  await desk(x, { tasks: [ACME], names: [ACME], history: { '2026-12-27': [[101, 9]] }, away: true })
  await open(x, '2026-12-28T10:00:00')
  await tab(page, 'My month').click()
  await expect(month(page)).toContainText('December 2026 did not load.')
  await desk(x, { away: false })
  await month(page).getByRole('button', { name: 'Try again' }).first().click()
  await expect(month(page)).toContainText('1 day reported')
}))

hiddenTest('hours on tasks that HRS no longer lists keep their customer: My projects, My month, goals, shared projects and the file', async () => run({}, async x => {
  const { page } = x
  await desk(x, { ...closed,
    goals: [{ id: 'g1', profileId: 'fixture-id', customer: 'Acme Labs', project: 'Website revamp', percent: 80, start: '2026-01-01', end: null }],
    rows: [{ id: 'r1', employee_id: 55, employee_name: 'Dana Example', customer: 'Acme Labs', project: 'Website revamp', task_id: 90, task_name: 'Web 2026 A',
      report_date: '2026-11-10', seconds: 18 * 3600, comment: 'x', reporting_from: 'OFFICE', from_time: null, to_time: null, shared_fictive_task_id: null, source: 'hrs' }] })
  await open(x, '2026-12-28T10:00:00')
  await button(page, 'Previous month').click()
  await expect(page.locator('.quick-project-cap').first()).toContainText(/Acme Labs.*162:00/)
  await tab(page, 'My month').click()
  await expect(row(page, 'Time breakdown')).toContainText('82% for customers')
  const all = await inside(page, 'Projects')
  await expect(all).toContainText('Acme Labs')
  await expect(all).toContainText('162:00')
  await expect(month(page)).not.toContainText(/Unknown|names no customer/)
  await expect(await inside(page, 'My goals')).toContainText('162:00')
  await expect(await inside(page, 'Shared projects')).toContainText('Dana Example')
  await openExport(page)
  await save(page)
  expect(await exported(x)).toEqual(['Acme Labs / Website revamp', 'Commit / Learning'])
}))

hiddenTest('the file waits for the names of closed tasks, and says so when HRS does not give them', async () => run({}, async x => {
  const { page } = x
  await desk(x, { ...closed, pastWait: 2500 })
  await open(x, '2026-12-28T10:00:00')
  await tab(page, 'My month').click()
  await button(page, 'Previous month').click()
  await openExport(page)
  await expect(dialog(page)).toContainText('The reports are still loading…')
  await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
  await save(page)
  expect(await exported(x)).toEqual(['Acme Labs / Website revamp', 'Commit / Learning'])

  // After another start HRS answers for today, but not for the earlier days.
  await desk(x, { pastWait: 0, pastAway: true })
  await page.reload()
  await tab(page, 'My month').click()
  await button(page, 'Previous month').click()
  await openExport(page)
  await expect(dialog(page)).toContainText('HRS did not answer for every task, so some rows have a project name in place of the customer.')
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await desk(x, { pastAway: false })
  await openExport(page)
  await expect(dialog(page)).toContainText('22 reports')
  await expect(dialog(page)).not.toContainText('HRS did not answer')
  await save(page)
  expect(await exported(x)).toEqual(['Acme Labs / Website revamp', 'Commit / Learning'])
}))

hiddenTest('no earlier list is read while every task is known, and one that HRS names nowhere is asked for once', async () => run({}, async x => {
  const { page } = x, october = async () => (await lists(x)).filter(date => date.startsWith('2026-10')).length
  await desk(x, { tasks: [ACME], names: [ACME], past: { '2026-10': [[101, 'Design sync', 'Old name', 'Website revamp']] }, history: { '2026-10-13': [[101, 9]], '2026-12-27': [[101, 9]] } })
  await open(x, '2026-12-28T10:00:00')
  await tab(page, 'My month').click()
  await expect(page.getByRole('button', { name: /^1–28 Oct, 2026: 9:00/ })).toBeVisible()
  expect(await october()).toBe(0)

  // Today's list names a task that both lists have.
  await desk(x, { history: { '2026-10-13': [[101, 5], [77, 1]], '2026-10-14': [[77, 9]], '2026-12-27': [[101, 9]] } })
  await page.reload()
  await tab(page, 'My month').click()
  await expect(page.getByRole('button', { name: /^1–28 Oct, 2026: 15:00/ })).toBeVisible()
  expect(await october()).toBe(1)
  // The shown month reads the list of every reported day anyway; two visits, and the unknown task adds nothing to them.
  await button(page, 'Previous month').click()
  await button(page, 'Previous month').click()
  await expect(await inside(page, 'Time breakdown')).toContainText('names no customer')
  await expect(await inside(page, 'Projects')).toContainText('Acme Labs')
  await expect(month(page)).not.toContainText('Old name')
  await expect.poll(october).toBeLessThanOrEqual(4)
}))

test('lists of other days only add what today does not have, and the search ends when HRS is silent', async () => {
  const today = new Map([[1, { taskId: 1, name: 'today' }]])
  const days = [{ date: '2026-10-01', reports: [{ taskId: 1 }, { taskId: 2 }, { taskId: 2 }] }, { date: '2026-10-02', reports: [{ taskId: 2 }, { taskId: 3 }, { taskId: 4 }, { taskId: 5 }] }]
  const asked: string[] = []
  const found = await tasksOf(days, today, async (taskId, date) => {
    asked.push(`${taskId} ${date}`)
    if (taskId === 5) return null
    return taskId === 2 ? [{ taskId: 1, name: 'older' }, { taskId: 2, name: 'old' }, { taskId: 3, name: 'old' }] : []
  })
  expect(asked).toEqual(['2 2026-10-01', '4 2026-10-02', '5 2026-10-02'])
  expect([...found.tasks.values()].map(task => `${task.taskId} ${task.name}`)).toEqual(['1 today', '2 old', '3 old'])
  expect(found.answered).toBe(false)
  expect(today.size).toBe(1)
  expect(await tasksOf(days.slice(0, 1), found.tasks, async () => { throw Error('nothing is unknown') })).toMatchObject({ answered: true })

  const list = [{ taskId: 1 }, { taskId: 2 }]
  expect(addTasks(list, [{ taskId: 2 }])).toBe(list)
  expect(addTasks(list, [{ taskId: 3 }, { taskId: 3 }, { taskId: 1 }]).map(task => task.taskId)).toEqual([1, 2, 3])
})
