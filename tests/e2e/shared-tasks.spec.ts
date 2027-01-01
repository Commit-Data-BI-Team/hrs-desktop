import { expect, test, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import * as XLSX from 'xlsx'
import { button, day, days, lastMonth, month, pickDay, preview, row, run, smart, tab, type Ctx } from './saving-app'
import { hiddenTest } from './hidden-screens'

// Shared tasks from the first day to the last: what counts in them, who may change them and what happens when they are gone.
test.setTimeout(150_000)
const TASK = '00000000-0000-4000-8000-000000000001'
const note = (page: Page) => page.locator('.sbp-note')
/**
 * The rules of the database (migration 006): nothing is reserved in a shared task for a day before it was made, and what is
 * used, what other saves hold and the new hours have to fit into its cap. A hold goes when it is released, or after 15 minutes.
 */
const strict = (app: Ctx['app']) => app.evaluate(({ ipcMain }) => {
  const x = Object.assign((globalThis as any).fixture, { holds: [] }), inIsrael = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' })
  const sum = (rows: any[], of: (row: any) => number) => rows.reduce((n, row) => n + of(row), 0)
  ipcMain.removeHandler('supabase:reserveReportCapacity')
  ipcMain.handle('supabase:reserveReportCapacity', (_e, p: any) => {
    const task = p.sharedTaskId && x.shared.find((t: any) => (t.id ?? '00000000-0000-4000-8000-000000000001') === p.sharedTaskId), first = task && inIsrael.format(new Date(task.createdAt))
    if (task && p.reportDate < first) throw Error('Shared task changed. Refresh before logging.')
    if (!task?.cappedHours && !x.shared[0]?.projectCappedHours) throw Error('Shared cap changed. Refresh before logging.')
    const counts = (row: any, id: string) => id === p.sharedTaskId && row.date >= first
    if (task?.cappedHours && (x.usageBase[p.sharedTaskId] ?? 0) + sum(x.server().filter((r: any) => counts(r, r.shared)), r => r.minutes * 60) +
      sum(x.holds.filter((h: any) => counts(h, h.task)), h => h.seconds) + p.seconds > task.cappedHours * 3600) throw Error('Shared task cap reached or reserved')
    const project = x.shared[0]?.projectCappedHours
    if (project && (x.usageBase[p.project] ?? 0) + sum(x.server().filter((r: any) => r.customer === p.customer), r => r.minutes * 60) + sum(x.holds, h => h.seconds) + p.seconds > project * 3600) throw Error('Project cap reached or reserved')
    const id = 'hold-' + x.reserved.push(p)
    x.holds.push({ id, task: p.sharedTaskId, date: p.reportDate, seconds: p.seconds })
    return id
  })
  ipcMain.removeHandler('supabase:releaseReportCapacity')
  ipcMain.handle('supabase:releaseReportCapacity', (_e, id: string) => {
    if (x.releaseFails) throw Error('fetch failed')
    x.released.push(id)
    x.holds = x.holds.filter((h: any) => h.id !== id)
  })
})
/** The team server keeps what was deleted there too, and it revives such a task for everybody whose computer does not say that it only repeats itself. */
const team = (app: Ctx['app']) => app.evaluate(({ ipcMain }) => {
  const x = Object.assign((globalThis as any).fixture, { sent: [], renamed: [], deleted: [] }), tasks = (ipcMain as any)._invokeHandlers.get('supabase:getSharedFictiveTasks')
  ipcMain.removeHandler('supabase:getSharedFictiveTasks')
  ipcMain.handle('supabase:getSharedFictiveTasks', async (...a) => ({ ...await tasks(...a), past: x.gone ?? [], projectHours: x.projectHours ?? [] }))
  ipcMain.removeHandler('supabase:archiveSharedFictiveTask')
  ipcMain.handle('supabase:archiveSharedFictiveTask', async (_e, id: string) => {
    const [task] = (await tasks()).tasks.filter((t: any) => t.id === id)
    x.deleted.push(id)
    await new Promise(done => setTimeout(done, 300))
    if (x.trouble) throw Error(x.trouble)
    x.shared = x.shared.filter((t: any) => (t.id ?? '00000000-0000-4000-8000-000000000001') !== id)
    x.gone = [{ ...task, archivedAt: new Date().toISOString() }, ...x.gone ?? []]
    return { id }
  })
  ipcMain.removeHandler('supabase:renameSharedFictiveTask')
  ipcMain.handle('supabase:renameSharedFictiveTask', (_e, p: any) => {
    x.renamed.push(p)
    if (x.trouble) throw Error(x.trouble)
    x.shared = x.shared.map((t: any) => ({ ...t, name: p.name }))
    return { name: p.name, updatedAt: new Date().toISOString() }
  })
  ipcMain.removeHandler('supabase:upsertSharedFictiveTask')
  ipcMain.handle('supabase:upsertSharedFictiveTask', async (_e, p: any) => {
    x.sent.push(p)
    if ((x.refuse ?? []).includes(p.name)) throw Error('fetch failed')
    const same = (t: any) => (t.id ?? '00000000-0000-4000-8000-000000000001') === p.id || t.jiraIssueKey === p.jiraIssueKey
    const known = [...x.shared, ...x.gone ?? []].find(same)
    if (known && p.repeat) return { shared: true, virtual: true, ...known }
    const task = { ...known, shared: true, virtual: true, name: p.name, jiraIssueKey: p.jiraIssueKey, customerName: p.customerName, projectName: p.projectName, hrsTaskIds: [String(p.originalHrsTaskId)], cappedHours: p.cappedHours, projectCappedHours: x.holds ?? p.projectCappedHours, id: known?.id ?? p.id, archivedAt: null, createdAt: new Date().toISOString(), createdBy: known?.createdBy ?? 'fixture-id' }
    x.shared = [...x.shared.filter((t: any) => !same(t)), task]
    x.gone = (x.gone ?? []).filter((t: any) => !same(t))
    return task
  })
})
/** A task that was added on this computer: what stays in its own store. */
const written = (page: Page, tasks: Record<string, unknown>[]) => page.evaluate(async list => {
  for (const task of list) await window.hrs.upsertProjectMission({
    customerName: 'Acme Labs', projectName: 'Website revamp', hrsTaskIds: ['101'], virtual: true, assignedEmployees: [], plannedHours: null, cappedHours: null, status: 'in_progress', dependencies: [], ...task
  } as never)
}, tasks)
const copies = (page: Page) => page.evaluate(async () => (await window.hrs.getProjectManagementConfig()).missions.map(mission => mission.name))
async function taskList(page: Page) {
  const form = button(page, 'Manual report')
  if (await form.getAttribute('aria-expanded') !== 'true') await form.click()
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Website revamp/ }).first().click()
  await page.getByRole('textbox', { name: 'Task', exact: true }).click()
  await expect(page.getByRole('option', { name: 'Add a task…' })).toBeVisible()
  return (await page.getByRole('option').allInnerTexts()).slice(1)
}
/** The form in which HRS answers: a month has no times at all, and the details of a day hold them inside each task. */
const asRecorded = (app: Ctx['app']) => app.evaluate(({ ipcMain }) => {
  const x = Object.assign((globalThis as any).fixture, { exports: [] }), handlers = (ipcMain as any)._invokeHandlers
  const reports = handlers.get('hrs:getReports'), tasks = handlers.get('hrs:getWorkLogs')
  ipcMain.removeHandler('hrs:getReports')
  ipcMain.handle('hrs:getReports', async (event, ...a) => {
    const month = await reports(event, ...a)
    return { ...month, days: month.days.map((d: any) => ({ ...d, reports: d.reports.map(({ from, to, ...rest }: any) => rest) })) }
  })
  ipcMain.removeHandler('hrs:getWorkLogs')
  ipcMain.handle('hrs:getWorkLogs', async (event, date?: string, ...a) => {
    const rows = date ? await x.read(date) : []
    return (await tasks(event, date, ...a)).map((task: any) => ({ ...task, reports: rows.filter((r: any) => r.taskId === task.taskId)
      .map((r: any) => ({ id: r.id, from: r.from, to: r.to, hours_HHMM: r.hours_HHMM, comment: r.comment, reporting_from: r.reporting_from })) }))
  })
  ipcMain.removeHandler('app:saveExport')
  ipcMain.handle('app:saveExport', (_e, p: any) => { x.exports.push(p); return '/tmp/' + p.defaultPath })
})
/** An old note of a whole month, which nobody sends by itself. */
const lastMonthOf = (at: dayjs.Dayjs) => at.subtract(1, 'month').format('YYYY-MM')
const held = (x: { reserved: { reportDate: string; sharedTaskId: string | null; seconds: number }[] }) =>
  x.reserved.map(r => [r.reportDate, r.sharedTaskId, r.seconds / 60])

/** The team's rows of these days: the last ones that came. */
const inTeam = (x: any, from = 0) => days.map(date => (x.sync.slice(from).filter((s: any) => s.start <= date && s.end >= date).at(-1)?.rows ?? [])
  .filter((r: any) => r.date === date).map((r: any) => [r.task, r.shared]))

/** The hours of a project in My projects. */
async function inProjects(page: any, project: string, hours: string) {
  const folded = page.getByRole('button', { name: /^My projects/, expanded: false })
  await expect(page.locator('.quick-project-caps')).toBeVisible()
  if (await folded.isVisible()) await folded.click()
  await expect(page.locator('.quick-project-toggle').filter({ hasText: project })).toContainText(hours)
}

test('a report of an earlier day counts in the shared task of the person who made it, with its cap, its issue and its project', async () => run({
  shared: [{ cappedHours: 14, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }]
}, async ({ app, page, get, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 from ${days[1]} to ${days[4]}`)
  await expect(page.locator('.sbp-row')).toHaveCount(4)
  await expect(smart(page)).not.toContainText('not counted')
  await button(page, 'Log 4 reports').click()
  await expect(note(page)).toContainText('All 4 reports saved.', { timeout: 60_000 })
  let x = await get()
  // HRS gets its own task, everything else the shared one. Its first day moved once.
  expect(Object.values(await hours()).flat()).toEqual(Array(4).fill('101 09:00 12:00 שוטף'))
  expect(x.starts).toEqual([[TASK, days[1]]])
  // Its hours are held before the first day moves, so on the first day that the task had.
  expect(held(x as any)).toEqual([days[3], days[2], days[3], days[4]].map(date => [date, TASK, 180]))
  expect(inTeam(x)).toEqual([[], ...Array(4).fill([['Launch page', TASK]])])
  expect(x.worklogs.map((w: any) => [w.issueKey, w.started.slice(0, 10), w.seconds])).toEqual(days.slice(1).map(date => ['DEMO-7', date, 3 * 3600]))
  // Twelve of its fourteen hours are used, so three more do not fit, on a still earlier day as well.
  await preview(page, `Acme Launch page 13-16 ${days[0]}`)
  await expect(smart(page).locator('p.tu-warn')).toHaveText('Launch page has 2:00 left of its 14:00 cap and needs 3:00. Change cap')
  await button(page, 'Log work').click()
  await expect(smart(page).getByRole('alert')).toContainText('Launch page has 2:00 left of its 14:00 cap and needs 3:00.', { timeout: 30_000 })
  // A report that is refused leaves the first day of the task where it was.
  expect((await get()).starts).toEqual([[TASK, days[1]]])
  await preview(page, `Acme Launch page 13-15 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  x = await get()
  expect([(await hours())[days[0]], inTeam(x)[0]]).toEqual([['101 13:00 15:00 שוטף'], [['Launch page', TASK]]])
  expect(await dayNames(page, days[0])).toEqual(['Portal · Launch page 13:00–15:00'])
  await page.keyboard.press('Escape')
  await inProjects(page, 'Portal', '14:00')
}))

test('reports that did not count in their shared task yet join it by themselves, and HRS is not written again', async () => run({
  shared: [{ cappedHours: 20, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }], startsFail: true
}, async ({ app, page, get, set, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 from ${days[1]} to ${days[3]}`)
  await button(page, 'Log 3 reports').click()
  await expect(note(page)).toContainText('All 3 reports saved.', { timeout: 60_000 })
  let x = await get()
  // As an older version left them: on the HRS task alone.
  expect(inTeam(x)).toEqual([[], [['Design sync', null]], [['Design sync', null]], [['Launch page', TASK]], []])
  const posts = x.posts.length, copies = x.sync.length, was = await hours(), issues = x.worklogs.length
  await set({ startsFail: false, starts: [] })
  await page.reload()
  await expect.poll(async () => inTeam(await get(), copies).slice(1, 3), { timeout: 30_000 }).toEqual([[['Launch page', TASK]], [['Launch page', TASK]]])
  x = await get()
  expect(x.starts).toEqual([[TASK, days[1]]])
  expect([x.posts.length, x.worklogs.length, await hours()]).toEqual([posts, issues, was])
  await lastMonth(page)
  expect(await dayNames(page, days[1])).toEqual(['Portal · Launch page 09:00–12:00'])
  await page.keyboard.press('Escape')
  await inProjects(page, 'Portal', '9:00')
  // It is done. Another start asks for nothing.
  await page.reload()
  await lastMonth(page)
  await page.waitForTimeout(1_500)
  expect((await get()).starts).toHaveLength(1)
}))

test('three tasks that were made today for reports of last month get all of them up to their caps, and HRS is not written again', async () => {
  const id = (n: number) => `00000000-0000-4000-8000-0000000000a${n}`, [first, second] = days
  await run({ startsFail: true, shared: [['Search filters', 4], ['Price list', 6], ['Photo upload', 2]].map(([name, cappedHours], n) =>
    ({ id: id(n), name, cappedHours, projectName: 'Portal', jiraIssueKey: `DEMO-1${n}`, createdAt: new Date().toISOString(), createdBy: 'fixture-id' })) }, async ({ page, get, set, hours }) => {
    await lastMonth(page)
    for (const [said, count] of [[`Acme Search filters 9-11 from ${first} to ${second}`, 2], [`Acme Price list 11-14 from ${first} to ${second}`, 2], [`Acme Photo upload 14-16 ${second}`, 1]] as const) {
      await preview(page, said)
      await button(page, count > 1 ? `Log ${count} reports` : 'Log work').click()
      await expect(smart(page)).toContainText(count > 1 ? `All ${count} reports saved.` : 'Report saved', { timeout: 60_000 })
    }
    let x = await get()
    expect(inTeam(x).slice(0, 2)).toEqual([Array(2).fill(['Design sync', null]), Array(3).fill(['Design sync', null])])
    const posts = x.posts.length, copies = x.sync.length, was = await hours(), issues = x.worklogs
    expect(issues.map((w: any) => w.issueKey).sort()).toEqual(['DEMO-10', 'DEMO-10', 'DEMO-11', 'DEMO-11', 'DEMO-12'])
    await set({ startsFail: false, starts: [] })
    await page.reload()
    const [search, prices, photos] = [['Search filters', id(0)], ['Price list', id(1)], ['Photo upload', id(2)]]
    await expect.poll(async () => inTeam(await get(), copies).slice(0, 2), { timeout: 60_000 }).toEqual([[search, prices], [search, prices, photos]])
    x = await get()
    expect(x.starts.sort()).toEqual([[id(0), first], [id(1), first], [id(2), second]])
    expect([x.posts.length, x.worklogs, await hours()]).toEqual([posts, issues, was])
    await lastMonth(page)
    await inProjects(page, 'Portal', '12:00')
  })
})

test('an early report joins the task of a colleague as soon as the colleague moves its first day', async () => run({
  shared: [{ projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'somebody-else' }]
}, async ({ app, page, get, set, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 from ${days[1]} to ${days[3]}`)
  await button(page, 'Log 3 reports').click()
  await expect(note(page)).toContainText('All 3 reports saved.', { timeout: 60_000 })
  let x = await get()
  expect(inTeam(x)).toEqual([[], [['Design sync', null]], [['Design sync', null]], [['Launch page', TASK]], []])
  const posts = x.posts.length, copies = x.sync.length, was = await hours()
  // The colleague reports the second of these days as well.
  await set({ shared: [{ ...x.shared[0], createdAt: days[2] + 'T06:00:00Z' }] })
  await page.reload()
  await expect.poll(async () => inTeam(await get(), copies)[2], { timeout: 30_000 }).toEqual([['Launch page', TASK]])
  await lastMonth(page)
  await page.waitForTimeout(1_500)
  x = await get()
  // The day before stays with the task of HRS, and this person asks for nothing.
  expect([inTeam(x)[1], x.starts, x.posts.length, await hours()]).toEqual([[['Design sync', null]], [], posts, was])
  const again = x.sync.filter((s: any) => s.start === days[2]).length
  await page.reload()
  await lastMonth(page)
  await page.waitForTimeout(1_500)
  expect((await get()).sync.filter((s: any) => s.start === days[2])).toHaveLength(again)
}))

test('the first day that a colleague moves while a report is being saved counts for this report', async () => run({
  shared: [{ projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'somebody-else' }], pause: 2_500
}, async ({ app, page, get, set }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await get()).posts.length, { timeout: 30_000 }).toBe(1)
  await set({ shared: [{ ...(await get()).shared[0], createdAt: days[0] + 'T06:00:00Z' }] })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  await expect.poll(async () => inTeam(await get())[1], { timeout: 15_000 }).toEqual([['Launch page', TASK]])
  expect((await get()).starts).toEqual([])
}))

test('a report that only the team server refuses leaves the first day of its task where it was', async () => run({
  shared: [{ cappedHours: 14, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }]
}, async ({ app, page, get, hours }) => {
  // A colleague is saving hours in it that are not counted yet.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('supabase:reserveReportCapacity')
    ipcMain.handle('supabase:reserveReportCapacity', (_e, p) => { (globalThis as any).fixture.reserved.push(p); throw Error('Shared task cap reached or reserved') })
  })
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect(smart(page).getByRole('alert')).toContainText('Launch page has 14:00 left, but other hours are being saved in it right now. Try again in a few minutes.', { timeout: 30_000 })
  const x = await get()
  expect([x.starts, held(x as any), Object.values(await hours()).flat()]).toEqual([[], [[days[3], TASK, 180]], []])
}))

test('a day that waits joins a task that the team gets only later', async () => run({ shared: [] }, async ({ app, page, get, set, hours }) => {
  const OWN = '00000000-0000-4000-8000-000000000009'
  await strict(app)
  await team(app)
  await set({ refuse: ['Own page'], sbFail: [days[1], days[2]] })
  await written(page, [{ id: OWN, name: 'Own page', jiraIssueKey: 'DEMO-9' }])
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await lastMonth(page)
  await preview(page, `Acme Own page 9-12 from ${days[1]} to ${days[2]}`)
  await button(page, 'Log 2 reports').click()
  await expect.poll(async () => Object.values(await hours()).flat(), { timeout: 60_000 }).toEqual(Array(2).fill('101 09:00 12:00 שוטף'))
  await page.waitForTimeout(1_000)
  expect(inTeam(await get())).toEqual([[], [], [], [], []])
  await set({ refuse: [], sbFail: [] })
  await page.reload()
  await expect.poll(async () => inTeam(await get()).slice(1, 3), { timeout: 20_000 }).toEqual([[['Own page', OWN]], [['Own page', OWN]]])
  const x = await get()
  expect([x.starts, x.posts.length]).toEqual([[[OWN, days[1]]], 2])
}))

test('the comment of an old report can be corrected when its shared task is full, and its hours do not join the task', async () => run({
  shared: [{ cappedHours: 10, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }], startsFail: true
}, async ({ app, page, get, set, hours }) => {
  const sunday = month.subtract(1, 'month').startOf('month').add(7, 'day'), old = sunday.add((7 - sunday.day()) % 7, 'day').format('YYYY-MM-DD')
  const there = async () => (await app.evaluate((_e, date) => (globalThis as any).fixture.read(date), old)).map((r: any) => [r.from, r.to, r.comment].join(' '))
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${old}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  // Since then the task was filled up with other days.
  await set({ startsFail: false, starts: [], reserved: [], usageBase: { [TASK]: 10 * 3600 } })
  await page.reload()
  await lastMonth(page)
  await button(page, 'Previous month').click()
  await pickDay(page, old)
  await button(page, 'Edit reports').click()
  await button(page, 'Edit').first().click()
  const form = page.locator('.re-form')
  await form.getByLabel('Comment', { exact: true }).fill('Prepared the page')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden({ timeout: 30_000 })
  expect(await there()).toEqual(['09:00 12:00 Prepared the page'])
  await page.waitForTimeout(1_000)
  const x = await get(), rows = x.sync.filter((s: any) => s.start <= old && s.end >= old).at(-1).rows.filter((r: any) => r.date === old)
  expect([x.starts, held(x as any), rows.map((r: any) => [r.task, r.shared])]).toEqual([[], [], [['Design sync', null]]])
}))

test('a report on the task of HRS moves to a shared task of an earlier or a later day, and stays one report in HRS', async () => run({
  shared: [{ cappedHours: 20, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }]
}, async ({ app, page, get, web, hours }) => {
  await strict(app)
  await web(days[1], [row(101, '09:00', '12:00', 'Prepared the page'), row(102, '13:00', '14:00', 'Triage')])
  await lastMonth(page)
  expect(await dayNames(page, days[1])).toEqual(['Website revamp · Design sync 09:00–12:00', 'Core platform · Triage 13:00–14:00'])
  await button(page, 'Edit').first().click()
  const form = page.locator('.re-form')
  await form.getByLabel('Customer and task').click()
  await page.getByRole('option', { name: /Launch page/ }).first().click()
  await expect(form.locator('.re-review')).not.toContainText('not counted')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden({ timeout: 30_000 })
  await expect.poll(async () => inTeam(await get())[1], { timeout: 30_000 }).toEqual([['Launch page', TASK], ['Triage', null]])
  const x = await get()
  expect((await hours())[days[1]]).toEqual(['101 09:00 12:00 Prepared the page', '102 13:00 14:00 Triage'])
  expect([x.starts, held(x as any)]).toEqual([[[TASK, days[1]]], [[days[3], TASK, 180]]])
  expect(x.worklogs.map((w: any) => [w.issueKey, w.started.slice(0, 10), w.seconds])).toEqual([['DEMO-7', days[1], 3 * 3600]])
}))

/** Puts the first report of the open day into the shared task, with other times. */
async function intoTask(page: Page, from: string, to: string) {
  await button(page, 'Edit').first().click()
  const form = page.locator('.re-form')
  await form.getByLabel('Customer and task').click()
  await page.getByRole('option', { name: /Launch page/ }).first().click()
  await form.getByLabel('Start').fill(from)
  await form.getByLabel('End').fill(to)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  return form
}

test('the last hours of a cap can be used again after a save that HRS did not answer', async () => run({
  shared: [{ cappedHours: 12, projectName: 'Portal', createdAt: days[0] + 'T06:00:00Z', createdBy: 'fixture-id' }], usageBase: { [TASK]: 10 * 3600 }
}, async ({ app, page, get, set, web, hours }) => {
  await strict(app)
  await web(days[1], [row(101, '09:00', '13:00', 'Prepared the page')])
  await set({ mode: { [days[1]]: 'lost' } })
  await lastMonth(page)
  await dayNames(page, days[1])
  await intoTask(page, '09:00', '11:00')
  await expect(page.getByText('HRS did not save this change. Try again.')).toBeVisible({ timeout: 30_000 })
  // HRS has nothing of it, so nothing is held for it either.
  await expect.poll(async () => (await get()).holds, { timeout: 15_000 }).toEqual([])
  await set({ mode: {} })
  await expect(await intoTask(page, '09:00', '11:00')).toBeHidden({ timeout: 30_000 })
  await expect.poll(async () => inTeam(await get())[1], { timeout: 30_000 }).toEqual([['Launch page', TASK]])
  expect([(await hours())[days[1]], (await get()).holds]).toEqual([['101 09:00 11:00 Prepared the page'], []])
}))

test('nothing is held any more when HRS had saved a report without an answer', async () => run({
  shared: [{ cappedHours: 6, projectName: 'Portal', createdAt: days[0] + 'T06:00:00Z', createdBy: 'fixture-id' }]
}, async ({ app, page, get, set, web }) => {
  await strict(app)
  await web(days[1], [row(101, '09:00', '13:00', 'Prepared the page')])
  await set({ mode: { [days[1]]: 'unclear' } })
  await lastMonth(page)
  await dayNames(page, days[1])
  await intoTask(page, '09:00', '13:00')
  await expect.poll(async () => { const x = await get(); return [x.reserved.length, inTeam(x)[1], x.holds] }, { timeout: 30_000 }).toEqual([1, [['Launch page', TASK]], []])
}))

test('hours are not counted twice once the team has a report that it got later', async () => run({
  shared: [{ cappedHours: 6, projectName: 'Portal', createdAt: days[0] + 'T06:00:00Z', createdBy: 'fixture-id' }], sbFail: [days[1]]
}, async ({ app, page, get, set, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-13 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Saved in HRS. Supabase gets it later.', { timeout: 30_000 })
  // Until the team has it, its hours are held.
  expect((await get()).holds.map((h: any) => h.seconds / 60)).toEqual([240])
  await set({ sbFail: [], releaseFails: true })
  await page.reload()
  await expect.poll(async () => inTeam(await get())[1], { timeout: 30_000 }).toEqual([['Launch page', TASK]])
  // The server did not hear that they are free. The next save says it again.
  await set({ releaseFails: false })
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-11 ${days[2]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect([(await hours())[days[2]], inTeam(await get())[2], (await get()).holds]).toEqual([['101 09:00 11:00 שוטף'], [['Launch page', TASK]], []])
}))

test('hours that somebody else holds right now are told as such', async () => run({
  shared: [{ cappedHours: 12, projectName: 'Portal', createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id' }], usageBase: { [TASK]: 10 * 3600 }
}, async ({ app, page, get, set, web, hours }) => {
  await strict(app)
  const theirs = { id: 'somebody', task: TASK, date: days[4], seconds: 1800 }
  await set({ holds: [theirs] })
  await web(days[1], [row(101, '09:00', '13:00', 'Prepared the page')])
  await lastMonth(page)
  await dayNames(page, days[1])
  const form = await intoTask(page, '09:00', '11:00')
  await expect(form.getByRole('alert')).toHaveText('The change was not saved. Launch page has 2:00 left, but other hours are being saved in it right now. Try again in a few minutes.', { timeout: 30_000 })
  const x = await get()
  expect([x.starts, x.holds, (await hours())[days[1]]]).toEqual([[], [theirs], ['101 09:00 13:00 Prepared the page']])
  // They made the cap smaller meanwhile, and this computer does not know it yet.
  await set({ holds: [], shared: [{ ...x.shared[0], cappedHours: 11 }] })
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('The change was not saved. Launch page has 1:00 left of its 11:00 cap and needs 2:00.', { timeout: 30_000 })
  await set({ shared: [{ ...x.shared[0], cappedHours: 12 }] })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForTimeout(500)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden({ timeout: 30_000 })
  expect([(await get()).starts, (await hours())[days[1]]]).toEqual([[[TASK, days[1]]], ['101 09:00 11:00 Prepared the page']])
}))

test('a report that moves into a shared task of its own project brings the project only what it gains', async () => run({
  shared: [{ cappedHours: 8, createdAt: days[3] + 'T06:00:00Z', createdBy: 'fixture-id', projectCappedHours: 20, projectBudgetCreatedAt: '2025-01-01T00:00:00Z' }],
  usageBase: { 'Website revamp': 19 * 3600 }
}, async ({ app, page, get, set, web, hours }) => {
  await strict(app)
  const theirs = { id: 'somebody', task: null, date: days[1], seconds: 3600 }
  await set({ holds: [theirs] })
  await web(days[1], [row(101, '09:00', '12:00', 'Prepared the page')])
  await web(days[2], [row(101, '09:00', '11:00', 'Wrote the texts')])
  await web(days[4], [row(101, '09:00', '12:00', 'Checked the page')])
  await lastMonth(page)
  await dayNames(page, days[1])
  // One hour longer. The last hour of the project is being taken by somebody else.
  const form = await intoTask(page, '09:00', '13:00')
  await expect(form.getByRole('alert')).toHaveText('The change was not saved. Acme Labs / Website revamp has less than 1:00 left of its cap. The hours of colleagues count too.', { timeout: 30_000 })
  await set({ holds: [] })
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toBeHidden({ timeout: 30_000 })
  expect(held(await get() as any)).toEqual([[days[3], null, 60]])
  // The other one only moves. The project is full, and it has these hours already.
  await page.keyboard.press('Escape')
  await dayNames(page, days[2])
  await expect(await intoTask(page, '09:00', '11:00')).toBeHidden({ timeout: 30_000 })
  await expect.poll(async () => { const teams = inTeam(await get()); return [teams[1], teams[2]] }, { timeout: 30_000 }).toEqual([[['Launch page', TASK]], [['Launch page', TASK]]])
  const now = await hours()
  expect([now[days[1]], now[days[2]], (await get()).holds, (await get()).reserved.length]).toEqual([['101 09:00 13:00 Prepared the page'], ['101 09:00 11:00 Wrote the texts'], [], 1])
  // Into the task itself no more fits than its cap.
  await page.keyboard.press('Escape')
  await dayNames(page, days[4])
  await expect((await intoTask(page, '09:00', '12:00')).getByRole('alert')).toContainText('has 2:00 left of its 8:00 cap and needs 3:00.', { timeout: 30_000 })
}))

test('days before a capped shared task began are saved and do not count in it when a colleague made it', async () => run({
  shared: [{ cappedHours: 20, createdAt: days[2] + 'T06:00:00Z', createdBy: 'somebody-else' }]
}, async ({ app, page, get, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 from ${days[0]} to ${days[4]}`)
  await expect(page.locator('.sbp-row')).toHaveCount(5)
  await expect(smart(page)).toContainText(`2 reports not counted in the shared task, it starts ${dayjs(days[2]).format(dayjs(days[2]).isSame(dayjs(), 'year') ? 'D MMM' : 'D MMM YYYY')}.`)
  await button(page, 'Log 5 reports').click()
  await expect(note(page)).toContainText('All 5 reports saved.', { timeout: 60_000 })
  const x = await get(), now = await hours()
  for (const date of days) expect(now[date], date).toEqual(['101 09:00 12:00 שוטף'])
  // Only the days that count are held in the shared task, and only they reach the team as its hours.
  expect(held(x as any)).toEqual(days.slice(2).map(date => [date, TASK, 180]))
  const team = x.sync.flatMap((s: any) => s.rows).filter((r: any) => days.includes(r.date))
  expect(days.map(date => team.filter((r: any) => r.date === date).map((r: any) => [r.task, r.shared])))
    .toEqual(days.map((_, i) => [i < 2 ? ['Design sync', null] : ['Launch page', TASK]]))
  expect(x.starts).toEqual([])
}))

const PORTAL = { customerName: 'Acme Labs', projectName: 'Portal' }
test('a cap that is too small is told before the list is sent, and changed right there', async () => run({
  shared: [{ cappedHours: 20, projectName: 'Portal', projectCappedHours: 15, projectBudgetCreatedAt: '2025-01-01T00:00:00Z', createdBy: 'fixture-id', createdAt: '2025-01-01T00:00:00Z' }],
  projectHours: [{ ...PORTAL, hours: 15, mine: true, setBy: null }], usageBase: { Portal: 12.5 * 3600, [TASK]: 6 * 3600 }
}, async ({ app, page, get, set, hours }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-14 from ${days[0]} to ${days[3]}`)
  await expect(page.locator('.sbp-row')).toHaveCount(4)
  // Twenty hours: the project has 2:30 left, the task itself 14:00.
  const told = smart(page).locator('.sbp > p.tu-warn')
  await expect(told).toHaveText(['Acme Labs / Portal has 2:30 left of its 15:00 cap and needs 20:00. Change cap', 'Launch page has 14:00 left of its 20:00 cap and needs 20:00. Change cap'])
  // Fewer reports need less.
  await page.locator('.sbp-row').nth(3).getByRole('checkbox').click()
  await expect(told).toHaveText(['Acme Labs / Portal has 2:30 left of its 15:00 cap and needs 15:00. Change cap', 'Launch page has 14:00 left of its 20:00 cap and needs 15:00. Change cap'])
  // Who sends all the same is stopped at the first one, in the same words, and nothing is written.
  await button(page, 'Log 3 reports').click()
  await expect(note(page)).toContainText('Acme Labs / Portal has 2:30 left of its 15:00 cap and needs 5:00. Saved 0 of 3. The later ones were not sent.', { timeout: 30_000 })
  expect(Object.values(await hours()).flat()).toEqual([])
  await button(page, 'Continue with 3 left').click()
  // The cap of the project.
  await told.first().getByRole('button', { name: 'Change cap' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change project cap' })
  await expect(dialog).toContainText('Acme Labs / Portal')
  await expect(dialog).toContainText('In hours. 12:30 used so far, 27:30 with these reports.')
  await expect(dialog.getByLabel('Project cap')).toHaveValue('15')
  await expect(dialog.getByLabel('Project cap')).toBeFocused()
  for (const [typed, stands] of [['', ''], ['1:2:3', '1:2:3'], ['0', '0']]) {
    await dialog.getByLabel('Project cap').fill(typed)
    await expect(dialog.getByLabel('Project cap')).toHaveValue(stands)
    await expect(button(dialog, 'Save cap')).toBeDisabled()
  }
  await set({ capFails: 'fetch failed' })
  await dialog.getByLabel('Project cap').fill('40')
  await button(dialog, 'Save cap').click()
  await expect(dialog.getByRole('alert')).toContainText('The cap could not be saved.')
  await set({ capFails: '' })
  // While it saves nothing closes it, so a refusal is always seen.
  await dialog.getByLabel('Project cap').press('Enter')
  await dialog.locator('.mantine-Modal-close').click({ timeout: 1_000 }).catch(() => {})
  await expect(dialog).toBeHidden()
  // Its own, written like the cap in the line.
  await expect(told).toHaveText(['Launch page has 14:00 left of its 20:00 cap and needs 15:00. Change cap'])
  await told.getByRole('button', { name: 'Change cap' }).click()
  const own = page.getByRole('dialog', { name: 'Change task cap' })
  await expect(own).toContainText('Launch page')
  await own.getByLabel('Task cap').fill('21:30')
  await button(own, 'Save cap').click()
  await expect(own).toBeHidden()
  await expect(told).toHaveCount(0)
  expect((await get()).caps.map((cap: any) => [cap.taskId ?? null, cap.customer, cap.project, cap.hours]))
    .toEqual([[null, 'Acme Labs', 'Portal', 40], [null, 'Acme Labs', 'Portal', 40], [TASK, 'Acme Labs', 'Portal', 21.5]])
  await button(page, 'Log 3 reports').click()
  await expect(note(page)).toContainText('All 3 reports saved.', { timeout: 60_000 })
  expect(Object.values(await hours()).flat()).toEqual(Array(3).fill('101 09:00 14:00 שוטף'))
  expect(held(await get() as any)).toEqual(days.slice(0, 3).map(date => [date, TASK, 300]))
}))

test('who did not set a cap reads who can change it, and days before it was set do not count in it', async () => run({
  shared: [{ projectName: 'Portal', projectCappedHours: 8, projectBudgetCreatedAt: days[1] + 'T06:00:00Z', createdBy: 'somebody-else', createdAt: '2025-01-01T00:00:00Z' }],
  projectHours: [{ ...PORTAL, hours: 8, mine: false, setBy: null }], usageBase: { Portal: 5 * 3600 }
}, async ({ app, page, get, hours }) => {
  await strict(app)
  await lastMonth(page)
  // The database counts from the day of the cap on, so nothing is refused before it.
  await preview(page, `Acme Launch page 9-14 ${days[0]}`)
  await expect(button(page, 'Log work')).toBeEnabled()
  await expect(smart(page).locator('p.tu-warn')).toHaveCount(0)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect((await get()).reserved).toEqual([])
  await app.evaluate(() => { (globalThis as any).fixture.usageBase.Portal = 0 })
  await preview(page, `Acme Launch page 9-14 ${days[1]}`)
  await expect(smart(page).locator('p.tu-warn')).toHaveText('Acme Labs / Portal has 3:00 left of its 8:00 cap and needs 5:00. Who set it or a manager can change it.')
  await expect(button(page, 'Change cap')).toHaveCount(0)
  // Hours of colleagues that only the server knows.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('supabase:reserveReportCapacity')
    ipcMain.handle('supabase:reserveReportCapacity', () => { throw Error('Project cap reached or reserved') })
  })
  await preview(page, `Acme Launch page 9-9:30 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect(smart(page).getByRole('alert')).toContainText('Acme Labs / Portal has less than 0:30 left of its cap. The hours of colleagues count too.', { timeout: 30_000 })
  expect(Object.values(await hours()).flat()).toEqual(['101 09:00 14:00 שוטף'])
}))

test('a cap is changed in My projects as well', async () => run({
  shared: [{ cappedHours: 6, projectName: 'Portal', projectCappedHours: 15, createdBy: 'fixture-id' }],
  projectHours: [{ ...PORTAL, hours: 15, mine: true, setBy: null }]
}, async ({ app, page, get }) => {
  await strict(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-11 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  await inProjects(page, 'Portal', '2:00')
  const row = page.locator('.quick-project-cap').filter({ hasText: 'Portal' })
  await row.locator('.quick-project-toggle').click()
  await expect(row).toContainText('2:00 / 15:00 · 13:00 left')
  await row.getByRole('button', { name: 'Change the cap of Acme Labs / Portal' }).click()
  const dialog = page.getByRole('dialog', { name: 'Change project cap' })
  await expect(dialog).toContainText('In hours. 2:00 used so far.')
  await dialog.getByLabel('Project cap').fill('45')
  await button(dialog, 'Save cap').click()
  await expect(dialog).toBeHidden()
  await expect(row).toContainText('2:00 / 45:00 · 43:00 left')
  await row.getByRole('button', { name: 'Change the cap of Launch page' }).click()
  await page.getByLabel('Task cap', { exact: true }).fill('8')
  await page.getByLabel('Task cap', { exact: true }).press('Enter')
  await expect(row).toContainText('2:00 / 8:00')
  expect((await get()).caps.map((cap: any) => [cap.taskId ?? null, cap.hours])).toEqual([[null, 45], [TASK, 8]])
}))

test('project hours that count are still checked on a day before the shared task began', async () => run({
  shared: [{ cappedHours: 20, createdAt: days[2] + 'T06:00:00Z', projectCappedHours: 10, projectBudgetCreatedAt: '2025-01-01T00:00:00Z' }],
  usageBase: { 'Website revamp': 7 * 3600 }
}, async ({ app, page, get, web, hours }) => {
  await strict(app)
  await web(days[1], [row(101, '09:00', '10:00', 'Launch page')])
  await lastMonth(page)
  // Two of the three hours that are left.
  await preview(page, `Acme Launch page 13-15 ${days[0]}`)
  await expect(smart(page)).toContainText('not counted in the shared task')
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect(held(await get() as any)).toEqual([[days[0], null, 120]])
  // Two more do not fit any more.
  await preview(page, `Acme Launch page 13-15 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect(smart(page).getByRole('alert')).toContainText('left of its 10:00 cap and needs 2:00.', { timeout: 30_000 })
  const now = await hours()
  expect([now[days[0]], now[days[1]]]).toEqual([['101 13:00 15:00 שוטף'], ['101 09:00 10:00 Launch page']])
  expect((await get()).reserved).toHaveLength(1)
}))

test('a report of such an early day can be made longer, by hand as well', async () => run({
  shared: [{ cappedHours: 20, createdAt: days[2] + 'T06:00:00Z' }]
}, async ({ app, page, get, hours }) => {
  await strict(app)
  await lastMonth(page)
  await pickDay(page, days[0])
  await button(page, 'Manual report').click()
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Website revamp/ }).first().click()
  await page.getByRole('textbox', { name: 'Task', exact: true }).click()
  await page.getByRole('option', { name: /Launch page/ }).first().click()
  await page.getByLabel('Start', { exact: true }).fill('09:00')
  await page.getByLabel('End', { exact: true }).fill('10:00')
  await page.getByLabel('Comment', { exact: true }).fill('Prepared the page')
  await expect(page.locator('.manual-report')).toContainText('not counted in the shared task, it starts ')
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]], { timeout: 30_000 }).toEqual(['101 09:00 10:00 Prepared the page'])
  await expect(page.locator('.manual-report')).toContainText('Report saved', { timeout: 30_000 })
  await button(page, 'Manual report').click()
  await day(page, days[0]).click()
  await button(page, 'Edit reports').click()
  await button(page, 'Edit').first().click()
  const form = page.locator('.re-form')
  await form.getByLabel('End', { exact: true }).fill('11:30')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await hours())[days[0]], { timeout: 30_000 }).toEqual(['101 09:00 11:30 Prepared the page'])
  expect((await get()).reserved).toEqual([])
}))

test('a shared task that the team deleted does not come back when the app starts', async () => run({
  shared: [{ cappedHours: 20 }],
  gone: [{ id: '00000000-0000-4000-8000-000000000021', name: 'Old landing page', jiraIssueKey: 'DEMO-21', archivedAt: '2026-12-20T08:00:00Z' }]
}, async ({ app, page, get }) => {
  await team(app)
  await written(page, [
    { id: '00000000-0000-4000-8000-000000000021', name: 'Old landing page', jiraIssueKey: 'DEMO-21', cappedHours: 10, projectCappedHours: 40 },
    { id: TASK, name: 'Launch page', jiraIssueKey: 'DEMO-7', cappedHours: 5 },
    { id: '00000000-0000-4000-8000-000000000022', name: 'Written offline', jiraIssueKey: 'DEMO-22', cappedHours: 8 }
  ])
  await page.reload()
  // What the team has is not sent, what it deleted stays deleted, and what it never got is shared.
  await expect.poll(() => copies(page)).toEqual([])
  const x = await get()
  expect(x.sent.map((p: any) => [p.name, p.repeat])).toEqual([['Old landing page', true], ['Written offline', true]])
  expect([x.shared.map((t: any) => t.name ?? 'Launch page'), x.gone.map((t: any) => t.name)]).toEqual([['Launch page', 'Written offline'], ['Old landing page']])
  await page.reload()
  await expect(page.getByRole('button', { name: 'Manual report' })).toBeEnabled()
  expect(await taskList(page)).toEqual(['Launch page · Shared', 'Written offline · Shared'])
  expect((await get()).sent).toHaveLength(2)
}))

test('another name for a shared task sends the name alone, and says in words when that did not work', async () => run({
  shared: [{ cappedHours: 20, projectCappedHours: 80 }], trouble: 'TypeError: fetch failed'
}, async ({ app, page, get }) => {
  await team(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  await button(page, 'Manual report').click()
  await page.locator('.quicklog-recent-shortcut').filter({ hasText: 'Launch page' }).click({ button: 'right' })
  await button(page, 'Rename shared task').click()
  const dialog = page.getByRole('dialog', { name: 'Rename shared task', exact: true })
  await dialog.getByLabel('Shared task name').fill('Landing page 2027')
  await dialog.getByRole('button', { name: 'Save name', exact: true }).click()
  await expect(dialog).toContainText('The name could not be saved. There is no connection.')
  await app.evaluate(() => { (globalThis as any).fixture.trouble = '' })
  await dialog.getByRole('button', { name: 'Save name', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('.quicklog-recent-shortcut').filter({ hasText: 'Landing page 2027' })).toBeVisible()
  const x = await get()
  expect([x.renamed, x.sent]).toEqual([Array(2).fill({ id: TASK, name: 'Landing page 2027' }), []])
}))

test('a day is remembered while it is on its way to the team, and it is sent when the app opens again', async () => run({}, async ({ app, page, get, hours }) => {
  // The team server takes the question and never answers. An answer that nothing refers to any more would be given up by Electron.
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, answer = (ipcMain as any)._invokeHandlers.get('supabase:syncWorkReports')
    x.silent = true
    ipcMain.removeHandler('supabase:syncWorkReports')
    ipcMain.handle('supabase:syncWorkReports', (event, p) => x.silent ? new Promise(done => { x.asked = ((globalThis as any).open ??= []).push(done) }) : answer(event, p))
  })
  await lastMonth(page)
  await preview(page, `Acme Design sync 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await get()).asked, { timeout: 30_000 }).toBe(1)
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 שוטף'])
  const waiting = () => page.evaluate(() => window.hrs.getPendingReportSyncMonths())
  expect(await waiting()).toEqual([`fixture-id|44|${days[0]}`])
  // Nobody sends it a second time while the first one may still arrive.
  await page.waitForTimeout(1500)
  expect((await get()).asked).toBe(1)
  await app.evaluate(() => { (globalThis as any).fixture.silent = false })
  await page.reload()
  await expect.poll(async () => (await get()).sync.flatMap((s: any) => s.rows).map((r: any) => [r.date, r.minutes]), { timeout: 30_000 }).toEqual([[days[0], 60]])
  await expect.poll(waiting).toEqual([])
}))

test('days that wait already stay in the list when a report is saved before the app has read them', async () => run({}, async ({ app, page, get, set, hours }) => {
  const waiting = () => page.evaluate(() => window.hrs.getPendingReportSyncMonths()), old = lastMonthOf(month)
  await page.evaluate(key => window.hrs.setPendingReportSyncMonths([key]), old)
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, stored = (ipcMain as any)._invokeHandlers.get('app:getPendingReportSyncMonths')
    ipcMain.removeHandler('app:getPendingReportSyncMonths')
    ipcMain.handle('app:getPendingReportSyncMonths', async (...a) => {
      if (x.slow === 'locked') throw Error('EBUSY: resource busy or locked')
      while (x.slow) await new Promise(done => setTimeout(done, 50))
      return stored(...a)
    })
    ipcMain.removeHandler('supabase:syncWorkReports')
    ipcMain.handle('supabase:syncWorkReports', () => { x.tries = (x.tries ?? 0) + 1; throw Error('fetch failed') })
  })
  await set({ slow: true })
  await page.reload()
  await lastMonth(page)
  await preview(page, `Acme Design sync 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]], { timeout: 30_000 }).toEqual(['101 09:00 10:00 שוטף'])
  await page.waitForTimeout(2000)
  await set({ slow: false })
  await expect(smart(page)).toContainText('Supabase gets it later.', { timeout: 30_000 })
  await expect.poll(waiting).toEqual([old, `fixture-id|44|${days[0]}`])
  expect((await get()).sync).toEqual([])
  // Another program holds the file for a while: the day is noted as soon as the list can be read again.
  await set({ slow: 'locked', tries: 0 })
  await page.reload()
  await lastMonth(page)
  await preview(page, `Acme Design sync 9-10 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[1]], { timeout: 30_000 }).toEqual(['101 09:00 10:00 שוטף'])
  await expect(smart(page)).toContainText('Supabase gets it later.', { timeout: 30_000 })
  // The days that wait were tried, and so was this one. None of them has left the list.
  await expect.poll(async () => (await get()).tries, { timeout: 30_000 }).toBeGreaterThanOrEqual(1)
  await page.waitForTimeout(1500)
  await set({ slow: false })
  await button(page, 'Close Smart Log').click()
  await preview(page, `Acme Design sync 9-10 ${days[2]}`)
  await button(page, 'Log work').click()
  await expect.poll(waiting, { timeout: 30_000 }).toEqual([old, ...days.slice(0, 3).map(day => `fixture-id|44|${day}`)])
}))

test('a day reported without Supabase is sent after the next sign-in of the same person, and never after that of somebody else', async () => run({
  account: false, person: 'a'.repeat(16), slow: true
}, async ({ app, page, get, set, hours }) => {
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, profile = { id: 'fixture-id', role: 'employee', display_name: 'Fixture', employee_id: 44, email: 'test@example.invalid' }
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', () => ({ configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: x.account ? profile.email : null, profile: x.account ? profile : null }))
    ipcMain.removeHandler('hrs:getSessionUser')
    ipcMain.handle('hrs:getSessionUser', async (_e, session: string) => {
      while (x.slow) await new Promise(done => setTimeout(done, 50))
      return session === x.session ? x.person : ''
    })
  })
  await page.reload()
  await lastMonth(page)
  await preview(page, `Acme Design sync 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  // HRS has the day but does not say yet who reported it. Until that is noted, the day is one to check.
  const unsure = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.unconfirmed.v1:')).map(key => key.split(':').pop()))
  await expect.poll(async () => (await hours())[days[0]], { timeout: 30_000 }).toEqual(['101 09:00 10:00 שוטף'])
  await page.waitForTimeout(500)
  expect(await unsure()).toEqual([days[0]])
  await set({ slow: false })
  await expect(smart(page)).toContainText('Saved in HRS. Supabase gets it once it is connected in Settings.', { timeout: 30_000 })
  expect(await unsure()).toEqual([])
  const waiting = () => page.evaluate(() => window.hrs.getPendingReportSyncMonths())
  await expect.poll(waiting).toEqual([expect.stringMatching(/^session-e2e.*\|unassigned\|/)])
  const [noted] = await waiting()
  expect(noted).toContain(days[0])
  // An older version kept only the sign-in, so nobody knows whose this day is.
  const unknown = `session-long-ago|unassigned|${days[1]}`
  await page.evaluate(key => window.hrs.getPendingReportSyncMonths().then(keys => window.hrs.setPendingReportSyncMonths([...keys, key])), unknown)
  const teamData = page.getByRole('button', { name: /^Supabase / })
  // The next morning somebody else is signed in on this computer.
  await set({ account: true, session: 'somebody-else', person: 'b'.repeat(16) })
  await page.reload()
  await tab(page, 'Settings').click()
  await expect(teamData).toBeVisible()
  await page.waitForTimeout(1500)
  // The note without a name was copied for whoever is here, who has no hours on that day. It stays for its own person.
  const copied = async () => (await get()).sync.flatMap((s: any) => s.rows).map((r: any) => [r.date, r.minutes, r.customer])
  expect([await copied(), await waiting()]).toEqual([[], [noted, unknown]])
  // And then the one who reported the day.
  await set({ session: 'next-morning', person: 'a'.repeat(16) })
  await page.reload()
  await expect.poll(copied, { timeout: 30_000 }).toEqual([[days[0], 60, 'Acme Labs']])
  await expect.poll(waiting).toEqual([unknown])
  // It is sent once.
  await page.waitForTimeout(1500)
  expect(await copied()).toHaveLength(1)
  // The other note goes when that month was copied by hand.
  await tab(page, 'Settings').click()
  await teamData.click()
  await button(page, 'Earlier month').click()
  await button(page, `Copy…: ${month.format('MMMM YYYY')}`).click()
  await button(page, `Copy ${month.format('MMMM')}`).click()
  await expect.poll(waiting, { timeout: 30_000 }).toEqual([])
}))

hiddenTest('equal reports of one day count in the project of their own task on every screen, as the team sees them', async () => run({
  shared: [{ projectName: 'Portal' }]
}, async ({ app, page, get, web }) => {
  await asRecorded(app)
  // The test world has reports of its own on some Fridays. How many depends on the month.
  for (let i = 1; i <= month.daysInMonth(); i++) if (month.date(i).day() > 4) await web(month.date(i).format('YYYY-MM-DD'), [])
  await page.reload()
  await lastMonth(page)
  const log = async (words: string) => {
    await tab(page, 'Log').click()
    await preview(page, `${words} ${days[0]}`)
    await button(page, 'Log work').click()
    await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  }
  /** My projects, My month and the file say the same. */
  const everywhere = async (projects: string[], file: string[]) => {
    const acme = async (list: string) => (await page.locator(list).allInnerTexts())
      .map(text => /Acme Labs.*?\d+:\d\d/.exec(text.replace(/\s+/g, ' '))?.[0]).filter(Boolean).sort()
    await expect(page.locator('.quick-project-caps')).toBeVisible()
    const folded = page.getByRole('button', { name: /^My projects/, expanded: false })
    if (await folded.isVisible()) await folded.click()
    await expect.poll(() => acme('.quick-project-toggle')).toEqual(projects)
    await tab(page, 'My month').click()
    await page.locator('.mm-row > button').filter({ hasText: 'Projects' }).first().click()
    await expect.poll(() => acme('.mm-line > button')).toEqual(projects)
    const { length } = (await get()).exports
    await button(page, 'Export detailed XLSX report').click()
    await page.getByRole('dialog').getByRole('button', { name: 'Export', exact: true }).click()
    await expect.poll(async () => (await get()).exports.length).toBe(length + 1)
    const { Sheets } = XLSX.read((await get()).exports[length].content, { type: 'base64' })
    const lines = XLSX.utils.sheet_to_json<string[]>(Sheets['Detailed hours'], { header: 1, raw: false }).filter(line => line[0] === days[0])
    expect(lines.map(line => [line[4], line[5], line[8].replace(/^0/, '')].join(' ')).sort()).toEqual(file)
  }
  // The day view: which reports it names after the shared task.
  const named = async () => {
    await tab(page, 'Log').click()
    await pickDay(page, days[0])
    await button(page, 'Edit reports').click()
    await expect(page.locator('.re-report').first()).toBeVisible()
    const names = (await page.locator('.re-where').allInnerTexts()).map(text => text.split('·').pop()!.trim().replace(/\s+/g, ' '))
    await page.keyboard.press('Escape')
    return names
  }
  const sent = async () => (await get()).sync.at(-1).rows.map((r: any) => [r.task, r.shared ? 'shared' : 'plain', r.minutes].join(' ')).sort()
  await log('Acme Launch page 9-10')
  await log('Acme Launch page 14-15')
  expect(await sent()).toEqual(['Launch page shared 60', 'Launch page shared 60'])
  await everywhere(['Acme Labs / Portal 2:00'], ['Portal Launch page 1:00', 'Portal Launch page 1:00'])
  expect(await named()).toEqual(['Launch page 09:00–10:00', 'Launch page 14:00–15:00'])
  // One more that is equal, made on the web between the two: it belongs to the HRS task.
  await web(days[0], [row(101, '09:00', '10:00', 'שוטף'), row(101, '11:00', '12:00', 'שוטף'), row(101, '14:00', '15:00', 'שוטף')])
  await page.reload()
  await lastMonth(page)
  await everywhere(['Acme Labs / Portal 2:00', 'Acme Labs / Website revamp 1:00'],
    ['Portal Launch page 1:00', 'Portal Launch page 1:00', 'Website revamp Design sync 1:00'])
  expect(await named()).toEqual(['Launch page 09:00–10:00', 'Design sync 11:00–12:00', 'Launch page 14:00–15:00'])
  await log('Acme Launch page 18-20')
  expect(await sent()).toEqual(['Design sync plain 60', 'Launch page shared 120', 'Launch page shared 60', 'Launch page shared 60'])
  await everywhere(['Acme Labs / Portal 4:00', 'Acme Labs / Website revamp 1:00'],
    ['Portal Launch page 1:00', 'Portal Launch page 1:00', 'Portal Launch page 2:00', 'Website revamp Design sync 1:00'])
}))

test('the cap of a task that is not shared yet counts equal reports of one day', async () => run({
  refuse: ['Written offline']
}, async ({ app, page, hours }) => {
  await team(app)
  await asRecorded(app)
  await written(page, [{ id: '00000000-0000-4000-8000-000000000022', name: 'Written offline', jiraIssueKey: 'DEMO-22', cappedHours: 2 }])
  await page.reload()
  await lastMonth(page)
  for (const time of ['9-10', '14-15']) {
    await preview(page, `Acme Written offline ${time} ${days[0]}`)
    await button(page, 'Log work').click()
    await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  }
  await preview(page, `Acme Written offline 16-17 ${days[1]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Written offline has nothing left of its 2:00 cap and needs 1:00.', { timeout: 30_000 })
  const now = await hours()
  expect([now[days[0]], now[days[1]]]).toEqual([['101 09:00 10:00 שוטף', '101 14:00 15:00 שוטף'], []])
}))

/** What a day calls its reports. */
async function dayNames(page: Page, date: string) {
  await tab(page, 'Log').click()
  await pickDay(page, date)
  await button(page, 'Edit reports').click()
  await expect(page.locator('.re-report').first()).toBeVisible()
  return (await page.locator('.re-where').allInnerTexts()).map(text => text.replace(/\s+/g, ' '))
}

test('a shared task is deleted after a question that names it, and its reports keep its name', async () => run({
  shared: [{ projectName: 'Portal', createdBy: 'fixture-id' }]
}, async ({ app, page, get, set, hours }) => {
  await team(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect(await taskList(page)).toEqual(['Launch page · Shared'])
  const question = page.getByRole('dialog', { name: 'Delete shared task', exact: true })
  const press = question.getByRole('button', { name: 'Delete for everybody', exact: true })
  // Neither the x nor a double click on it deletes anything.
  await page.getByLabel('Delete Launch page').dblclick()
  await expect(question).toContainText('Launch page disappears for the whole team.')
  await expect(question).toContainText('Its reports stay and keep this name.')
  await question.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(question).toBeHidden()
  expect([(await get()).deleted, await taskList(page)]).toEqual([[], ['Launch page · Shared']])
  await set({ trouble: 'TypeError: fetch failed' })
  await page.getByLabel('Delete Launch page').click()
  await page.waitForTimeout(500)
  await press.click()
  await expect(question).toContainText('The task could not be deleted. There is no connection.')
  await set({ trouble: '', deleted: [] })
  await press.dblclick()
  await expect(question).toBeHidden()
  expect((await get()).deleted).toEqual([TASK])
  expect(await taskList(page)).toEqual(['Design sync'])
  await page.keyboard.press('Escape')
  await button(page, 'Manual report').click()
  // The report stays what it was: in the day, in its form, in My projects and for the team, also after a new start.
  for (const start of ['now', 'later']) {
    if (start === 'later') {
      await page.reload()
      await lastMonth(page)
    }
    expect(await dayNames(page, days[0]), start).toEqual(['Portal · Launch page 09:00–10:00'])
    await page.keyboard.press('Escape')
    await expect(page.locator('.quick-project-toggle').filter({ hasText: 'Portal' })).toContainText('1:00')
  }
  await preview(page, `Acme Design sync 14-15 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 שוטף', '101 14:00 15:00 שוטף'])
  expect((await get()).sync.at(-1).rows.map((r: any) => [r.from, r.task, r.shared]).sort()).toEqual([['09:00', 'Launch page', TASK], ['14:00', 'Design sync', null]])
}))

test('a longer report of a deleted shared task is checked against the hours of its project', async () => run({
  shared: [{ projectName: 'Portal', cappedHours: 1, createdBy: 'fixture-id' },
    { id: '00000000-0000-4000-8000-000000000002', name: 'Second page', jiraIssueKey: 'DEMO-8', projectName: 'Portal', projectCappedHours: 3, projectBudgetCreatedAt: '2025-01-01T00:00:00Z' }]
}, async ({ app, page, get, hours }) => {
  await team(app)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  await taskList(page)
  await page.getByLabel('Delete Launch page').click()
  await page.waitForTimeout(500)
  await button(page, 'Delete for everybody').click()
  await expect(button(page, 'Delete for everybody')).toBeHidden()
  await page.keyboard.press('Escape')
  await dayNames(page, days[0])
  const form = page.locator('.re-form')
  const end = async (time: string) => {
    if (!await form.isVisible()) await button(page, 'Edit').first().click()
    await expect(form.getByLabel('Customer and task')).toHaveValue(/Portal · Launch page · Shared$/)
    await form.getByLabel('End', { exact: true }).fill(time)
    await form.getByRole('button', { name: 'Save', exact: true }).click()
  }
  // Its own cap went with it, the hours of the project did not.
  await end('13:00')
  await expect(form).toContainText('Acme Labs / Portal has 2:00 left of its 3:00 cap and needs 3:00.')
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 שוטף'])
  await end('11:30')
  await expect.poll(async () => (await hours())[days[0]], { timeout: 30_000 }).toEqual(['101 09:00 11:30 שוטף'])
  expect((await get()).reserved.slice(1).map((r: any) => [r.customer, r.project, r.sharedTaskId, r.seconds / 60])).toEqual([['Acme Labs', 'Portal', null, 90]])
  await expect.poll(async () => (await get()).sync.at(-1).rows.map((r: any) => [r.task, r.shared, r.minutes])).toEqual([['Launch page', TASK, 150]])
}))

test('a task that exists only here goes at once when it was never used, and after a question when it has reports', async () => run({
  refuse: ['Never used', 'Written offline']
}, async ({ app, page, get, hours }) => {
  await team(app)
  await written(page, [
    { id: '00000000-0000-4000-8000-000000000022', name: 'Written offline', jiraIssueKey: 'DEMO-22' },
    { id: '00000000-0000-4000-8000-000000000023', name: 'Never used', jiraIssueKey: 'DEMO-23' }
  ])
  await page.reload()
  await lastMonth(page)
  await preview(page, `Acme Written offline 9-10 ${days[0]}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
  expect(await taskList(page)).toEqual(['Never used · Not shared yet', 'Written offline · Not shared yet'])
  await page.getByLabel('Delete Never used').click()
  await expect.poll(() => copies(page)).toEqual(['Written offline'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await taskList(page)
  await page.getByLabel('Delete Written offline').click()
  const question = page.getByRole('dialog', { name: 'Delete task', exact: true })
  await expect(question).toContainText('Written offline is only on this computer and disappears here.')
  await expect(question).toContainText('Its reports stay and count for the task in HRS.')
  expect(await copies(page)).toEqual(['Written offline'])
  await page.waitForTimeout(500)
  await question.getByRole('button', { name: 'Delete task', exact: true }).click()
  await expect(question).toBeHidden()
  expect([await copies(page), (await get()).deleted]).toEqual([[], []])
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 שוטף'])
}))

/** Jira makes an issue for every new task. */
const issues = (app: Ctx['app']) => app.evaluate(({ ipcMain }) => {
  let made = 30
  for (const [name, answer] of [['jira:getMappings', () => ({ 'Acme Labs': 'DEMO-1' })], ['jira:getEpics', () => [{ key: 'DEMO-1', summary: 'Acme Labs' }]],
    ['jira:createIssue', (_e: unknown, p: any) => ({ key: 'DEMO-' + made++, parentIssueKey: 'DEMO-1', estimateSeconds: p.estimateSeconds })]] as const) {
    ipcMain.removeHandler(name)
    ipcMain.handle(name, answer)
  }
})
async function addTask(page: Page) {
  await taskList(page)
  await page.getByRole('option', { name: 'Add a task…' }).click()
  const add = page.getByRole('dialog', { name: 'Add task', exact: true }), box = (name: string) => add.getByRole('textbox', { name, exact: true })
  await box('Task in HRS').click()
  await page.getByRole('option', { name: 'Design sync · Website revamp' }).click()
  return { add, box, press: async () => { await add.getByRole('button', { name: 'Add task', exact: true }).click(); await expect(add).toBeHidden() } }
}

test('Add task shows which hours hold for the project and who has set them, and sends them only when they were changed', async () => run({
  projectHours: [{ customerName: 'acme labs', projectName: 'Website  revamp', hours: 80, mine: false, setBy: null }]
}, async ({ app, page, get, set }) => {
  await team(app)
  await issues(app)
  await page.reload()
  const sent = async () => (await get()).sent.map((p: any) => [p.name, p.cappedHours, p.projectCappedHours])
  const colleague = await addTask(page)
  await expect(colleague.box('Project cap')).toHaveValue('80')
  await expect(colleague.box('Project cap')).toBeDisabled()
  await expect(colleague.add).toContainText('A colleague set it, so only they or a manager can change it.')
  await colleague.box('Task name').fill('Landing page')
  await colleague.box('Task cap').fill('10')
  await colleague.press()
  // On 1.0.30 other hours were refused there, and with them the task.
  await expect(page.locator('#manual-task')).toHaveValue('Landing page · Shared')
  expect([await sent(), await copies(page)]).toEqual([[['Landing page', 10, null]], []])
  await set({ projectHours: [{ customerName: 'Acme Labs', projectName: 'Website revamp', hours: 80, mine: true, setBy: null }] })
  await page.reload()
  const mine = await addTask(page)
  await expect(mine.box('Project cap')).toHaveValue('80')
  await expect(mine.add).toContainText('You set it.')
  // An empty field changes nothing, and shows what stays.
  await mine.box('Project cap').fill('')
  await expect(mine.box('Project cap')).toHaveAttribute('placeholder', '80')
  await mine.box('Task name').fill('Second page')
  await mine.press()
  const other = await addTask(page)
  await other.box('Task name').fill('Third page')
  // A cap can be typed as it stands everywhere else, and what is no length is not taken for one.
  await other.box('Project cap').fill('12:0:30')
  await expect(other.add).toContainText('Write 40 or 40:30.')
  await expect(other.add.getByRole('button', { name: 'Add task', exact: true })).toBeDisabled()
  await other.box('Project cap').fill('120:30')
  await other.press()
  expect((await sent()).slice(1)).toEqual([['Second page', null, null], ['Third page', null, 120.5]])
  // The app was open for days, and a colleague has set other hours since.
  await set({ projectHours: [], holds: 60 })
  await page.reload()
  const late = await addTask(page)
  await expect(late.box('Project cap')).toHaveValue('')
  await late.box('Task name').fill('Fourth page')
  await late.box('Project cap').fill('40')
  await late.press()
  await expect(page.getByRole('alert')).toContainText('The task was added. The project cap stays at 60:00, a colleague has set it meanwhile.')
}))

test('a task that the team does not have yet says so where it is chosen, and "Try again" shares it', async () => run({
  refuse: ['Written offline', 'Landing page']
}, async ({ app, page, get, set }) => {
  await team(app)
  await issues(app)
  await written(page, [
    { id: '00000000-0000-4000-8000-000000000022', name: 'Written offline', jiraIssueKey: 'DEMO-22' },
    { id: '00000000-0000-4000-8000-000000000023', name: 'Also offline', jiraIssueKey: 'DEMO-23' }
  ])
  await page.reload()
  // The one that fails does not stop the other one.
  await expect.poll(() => copies(page)).toEqual(['Written offline'])
  expect(await taskList(page)).toEqual(['Also offline · Shared', 'Written offline · Not shared yet'])
  await page.getByRole('option', { name: /Written offline/ }).click()
  const form = page.locator('.manual-report'), told = 'The team does not see this task yet. There is no connection. Try again'
  await expect(form).toContainText(told)
  const tries = async (name: string) => (await get()).sent.filter((p: any) => p.name === name).length, before = await tries('Written offline')
  await button(page, 'Try again').click()
  await expect.poll(() => tries('Written offline')).toBe(before + 1)
  await expect(form).toContainText(told)
  await set({ refuse: ['Landing page'] })
  await button(page, 'Try again').dblclick()
  await expect(page.locator('#manual-task')).toHaveValue('Written offline · Shared')
  await expect(form).not.toContainText('does not see this task')
  expect([await tries('Written offline'), await copies(page)]).toEqual([before + 2, []])
  // A new task that cannot be shared at once says it in the same place, and nowhere twice.
  const { box, press } = await addTask(page)
  await box('Task name').fill('Landing page')
  await press()
  await expect(page.locator('#manual-task')).toHaveValue('Landing page · Not shared yet')
  await expect(form).toContainText(told)
  await expect(page.getByRole('alert')).toHaveCount(0)
}))
