import { test, expect, type Locator, type Page } from '@playwright/test'
import { _electron as electron, type ElectronApplication } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import dayjs from 'dayjs'
import { withJiraLoggedEntryAliases } from '../../src/jiraLinks'

// The day dialog against the app's own in-memory HRS: the real payload check, day guard, write and read-back run.
// Only the calls are counted on the way, and Jira and Supabase are small lists. All names are invented.
type Row = { taskId: number; from: string; to: string; comment: string; reporting_from: string }
const SHARED = '00000000-0000-4000-8000-00000000c001'
const row = (taskId: number, from: string, to: string, comment: string, reporting_from = 'OFFICE'): Row => ({ taskId, from, to, comment, reporting_from })
const DAY = [row(101, '09:00', '10:00', 'alpha'), row(102, '10:00', '11:00', 'bravo', 'HOME'), row(101, '11:00', '12:00', 'charlie')]

let app: ElectronApplication, page: Page, dir = ''
test.setTimeout(40000)
test.beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-edit-fixture-'))
  app = await electron.launch({ args: ['.', '--user-data-dir=' + dir], env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', E2E_USE_FILE: '1' } })
  page = await app.firstWindow()
  page.setDefaultTimeout(8000)
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as any)._invokeHandlers as Map<string, Function>
    const real = { log: handlers.get('hrs:logWork')!, reports: handlers.get('hrs:getReports')! }
    const mock = (name: string, f: Function) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...a) => f(...a)) }
    const tasks = [
      [101, 'שעות מומחה', 'ספורט הדגמה', 'מכרז BI'], [104, 'תמיכה', 'ספורט הדגמה', 'מכרז BI'],
      [102, 'Architecture', 'Orchid Bank', 'Payments'], [103, 'Discovery', 'Orchid Bank', 'Mobile app'], [105, 'Workshop', 'Fern Clinic', 'Rollout'], [106, 'Vacation', 'Own company', 'Absence']
    ].map(([taskId, taskName, customerName, projectName]) => ({ taskId, taskName, customerName, projectName, projectInstance: projectName,
      reporting_mode: taskId === 106 ? 'HOURLY' : 'FROM_TO', commentsRequired: true, isActiveTask: true }))
    const names = (r: any) => { const t = tasks.find(t => t.taskId === r.taskId); return { ...r, taskName: t?.taskName, projectInstance: t?.projectInstance } }
    const x: any = { real, writes: [], deletes: 0, jira: [], worklogs: [], fail: [], sync: [], reserved: [], released: [], shared: [], usage: {}, usedShared: 0, lost: false, refuse: '' }
    Object.assign(globalThis, { fixture: x })
    x.read = async (date: string) => (await real.reports(null, date, date)).days[0].reports
    // Somebody else changes the day in HRS. It is not counted as a write of the app.
    x.put = async (date: string, rows: any[]) => real.log(null, { date, workLogs: rows.map((r: any, i: number) => {
      const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), length = m(r.to) - m(r.from)
      return { id: i + 1, from: r.from, to: r.to, hours: length / 60, hours_HHMM: String(Math.floor(length / 60)).padStart(2, '0') + ':' + String(length % 60).padStart(2, '0'),
        comment: r.comment, notSaved: false, reporting_from: r.reporting_from, taskId: r.taskId }
    }) }, { before: await x.read(date), session: 'e2e' })
    ipcMain.removeHandler('hrs:logWork')
    ipcMain.handle('hrs:logWork', async (event, payload, guard) => {
      x.writes.push(payload.workLogs)
      if (x.refuse) throw Error(x.refuse)
      if (x.between) await x.put(payload.date, x.between)
      const done = await real.log(event, payload, guard)
      if (x.lost) throw Error('HRS_PENDING_VERIFICATION: Check this day in HRS before trying again.')
      return done
    })
    mock('hrs:deleteLog', () => { x.deletes++; throw Error('An edit never deletes a day') })
    mock('hrs:getReports', async (a: string, b: string) => {
      const report = await real.reports(null, a, b)
      return { ...report, days: report.days.map((d: any) => ({ ...d, reports: d.reports.map(names) })) }
    })
    mock('hrs:getWorkLogs', (day?: string) => { if (day && x.noDetails) throw Error('HRS_TEMPORARY_UNAVAILABLE: HRS returned 503'); return tasks })
    mock('holidays:getIsraeli', () => [])
    mock('smart-log:status', () => ({ phase: x.model ? 'ready' : 'missing', notice: false }))
    mock('smart-log:extract', (text: string) => { x.asked.push(text); return x.model })
    mock('supabase:getStatus', () => ({ configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: 'test@example.invalid',
      profile: { id: 'fixture-id', role: 'employee', display_name: 'Fixture', employee_id: 44, email: 'test@example.invalid' } }))
    mock('supabase:getWorkReports', () => [])
    mock('supabase:prepareReportSync', () => 'snapshot')
    mock('supabase:syncWorkReports', (p: any) => { if (p.startDate === x.offline?.day && x.offline.times-- > 0) throw Error('offline'); x.sync.push(p); return { synced: p.rows.length } })
    mock('supabase:getProjectUsage', (q: any) => ({ ...q, usedSeconds: (x.usage[q.project] ?? 0) * 3600, contributorCount: 1,
      employees: [{ employeeId: 44, employeeName: 'Fixture', seconds: (x.usage[q.project] ?? 0) * 3600 }] }))
    mock('supabase:reserveReportCapacity', (p: any) => { x.reserved.push(p); return 'hold-' + x.reserved.length })
    mock('supabase:releaseReportCapacity', (id: string) => { x.released.push(id); return true })
    mock('supabase:getSharedFictiveTasks', () => ({ available: true, globalHoursAvailable: true, tasks: x.shared }))
    mock('supabase:getSharedFictiveTaskUsage', ({ taskIds }: { taskIds: string[] }) => taskIds.map(taskId => ({ taskId, usedSeconds: x.usedShared * 3600, contributorCount: 1,
      employees: [{ employeeId: 44, employeeName: 'Fixture', seconds: x.usedShared * 3600 }] })))
    mock('jira:getMappings', () => ({ 'ספורט הדגמה': 'DEMO-1', 'Orchid Bank': 'DEMO-2' }))
    const jira = (kind: string, p: any) => { x.jira.push({ kind, ...p }); const problem = x.fail.shift(); if (problem) throw Error(problem) }
    mock('jira:getIssueWorklogs', (issue: string) => x.worklogs.filter((w: any) => w.issueKey === issue))
    mock('jira:findWorklogsForDate', () => ({ worklogs: x.worklogs, partial: false }))
    mock('jira:addWorklog', (p: any) => { jira('add', p); const w = { id: String(9100 + x.jira.length), authorId: 'me', ...p }; x.worklogs.push(w); return w })
    mock('jira:updateWorklog', (p: any) => { jira('update', p); return true })
    mock('jira:canDeleteWorklog', (p: any) => { if (x.locked) throw Error('JIRA_WORKLOG_DELETE_PERMISSION_REQUIRED: ' + p.issueKey); return x.worklogs.some((w: any) => w.id === p.worklogId) })
    mock('jira:deleteWorklog', (p: any) => { jira('delete', p); x.worklogs = x.worklogs.filter((w: any) => w.id !== p.worklogId); return true })
  })
})
test.afterAll(async () => {
  await app?.close().catch(() => {})
  await fs.rm(dir, { recursive: true, force: true })
})

const date = dayjs().date(12).format('YYYY-MM-DD')
const fixture = () => app.evaluate(async (_e, date) => {
  const { writes, deletes, jira, worklogs, sync, reserved, released, read } = (globalThis as any).fixture
  return { writes, deletes, jira, worklogs, sync, reserved, released, day: await read(date) }
}, date) as Promise<{ writes: any[][]; deletes: number; jira: any[]; worklogs: any[]; sync: any[]; reserved: any[]; released: string[]; day: any[] }>
const set = (values: Record<string, unknown>) => app.evaluate((_e, v) => { Object.assign((globalThis as any).fixture, v) }, values)
const others = (rows: Row[], on = date) => app.evaluate(async (_e, { on, rows }) => { await (globalThis as any).fixture.put(on, rows) }, { on, rows })
const times = (rows: any[]) => rows.map(r => [r.taskId, r.from, r.to, r.comment, r.reporting_from].join(' '))
const synced = async (on = date) => (await fixture()).sync.filter(p => p.startDate === on).at(-1)?.rows as any[]

// Not the card over a day: it opens when a closed dialog leaves the pointer over the calendar.
const dialog = () => page.getByRole('dialog').and(page.locator(':not(.calendar-day-hover-dropdown)'))
const form = () => page.getByRole('group', { name: 'Edit report' })
const field = (name: string): Locator => form().getByLabel(name, { exact: true })
const button = (name: string) => dialog().getByRole('button', { name, exact: true })
const dayButton = (n = 12) => page.locator('button.tray-day-button:not(.is-outside)').filter({ has: page.locator('.tray-day-number', { hasText: new RegExp('^' + n + '$') }) })
async function start(setup: { rows?: Row[]; linked?: boolean; hoursOnly?: number; [key: string]: unknown } = {}) {
  const { rows = DAY, linked, hoursOnly, ...values } = setup
  const link = { issueKey: 'DEMO-1', worklogId: '9001', loggedAt: '2026-01-01T00:00:00.000Z' }
  const first = { ...rows[0], hours_HHMM: '01:00', projectInstance: 'מכרז BI' }
  await set({ writes: [], deletes: 0, jira: [], fail: [], sync: [], reserved: [], released: [], shared: [], usage: {}, usedShared: 0, lost: false, refuse: '', offline: null, between: null, noDetails: false, model: null, asked: [], locked: false,
    worklogs: linked ? [{ id: '9001', issueKey: 'DEMO-1', started: dayjs(date + 'T09:00').format('YYYY-MM-DDTHH:mm:ss.000ZZ'), seconds: 3600, comment: 'alpha', authorId: 'me' }] : [], ...values })
  await others(rows)
  // HRS kept only the hours of this row.
  if (hoursOnly !== undefined) await app.evaluate(async (_e, { date, hoursOnly }) => { Object.assign((await (globalThis as any).fixture.read(date))[hoursOnly], { from: '', to: '' }) }, { date, hoursOnly })
  await page.evaluate(async links => {
    localStorage.clear()
    await window.hrs.setJiraLoggedEntries(links)
    await window.hrs.setPendingReportSyncMonths([])
  }, linked ? withJiraLoggedEntryAliases({}, first, date, link) : {})
  await open(rows.length)
}
async function open(reports: number) {
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true; return window.hrs.setTrayPinned(true) })
  await expect(dayButton()).toHaveClass(/has-reports/)
  await dayButton().click({ button: 'right' })
  await expect(button('Edit')).toHaveCount(reports)
}
async function choose(search: string, name: RegExp) {
  await field('Customer and task').fill(search)
  await page.getByRole('option', { name }).click()
}
async function save() {
  await expect(button('Save')).toBeEnabled()
  await button('Save').click()
  await expect(form()).toHaveCount(0)
}
const notice = () => dialog().getByRole('status')

test('only the task changes: one write, the row keeps its place, times, comment and location, the others are untouched', async () => {
  await start()
  await button('Edit').first().click()
  await expect(field('What should change?')).toBeFocused()
  await expect(field('Start')).toHaveValue('09:00')
  await expect(field('End')).toHaveValue('10:00')
  await expect(field('Comment')).toHaveValue('alpha')
  await expect(form().getByText('Nothing changed yet.')).toBeVisible()
  await expect(button('Save')).toBeDisabled()
  await choose('payments', /Architecture/)
  await expect(form().locator('.re-review')).toHaveText('ספורט הדגמה → Orchid Bank')
  await save()
  await expect(notice()).toHaveText('Report saved.')
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.deletes).toBe(0)
  expect(times(x.writes[0])).toEqual(['102 09:00 10:00 alpha OFFICE', '102 10:00 11:00 bravo HOME', '101 11:00 12:00 charlie OFFICE'])
  expect(times(x.day)).toEqual(times(x.writes[0]))
  expect(x.jira).toEqual([])
  // The month copy is replaced as a whole: the old project loses the hour, nothing is doubled.
  const rows = await synced()
  expect(rows.map(r => [r.task_id, r.customer, r.project, r.from_time, r.shared_fictive_task_id])).toEqual([
    [102, 'Orchid Bank', 'Payments', '09:00', null], [102, 'Orchid Bank', 'Payments', '10:00', null], [101, 'ספורט הדגמה', 'מכרז BI', '11:00', null]])
  await expect(button('Edit').first()).toBeFocused()
})

test('a Hebrew sentence fills task, time and comment for review, and one Save writes them together', async () => {
  await start()
  await button('Edit').first().click()
  await field('What should change?').fill('להעביר ל-Orchid Bank Discovery, 09:00-10:30, הערה: תיקון נתונים')
  // A sentence that was not used yet is never saved around.
  await expect(button('Save')).toBeDisabled()
  await expect(form().getByText('Press Enter to use your text, or clear it.')).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(field('Customer and task')).toHaveValue('Orchid Bank · Mobile app · Discovery')
  await expect(field('End')).toHaveValue('10:30')
  await expect(field('Comment')).toHaveValue('תיקון נתונים')
  await expect(form().locator('.re-review')).toContainText('ספורט הדגמה → Orchid Bank')
  await expect(form().locator('.re-review')).toContainText('09:00–10:00 → 09:00–10:30')
  expect((await fixture()).writes).toEqual([])
  await save()
  const x = await fixture()
  expect(x.writes.map(times)).toEqual([['103 09:00 10:30 תיקון נתונים OFFICE', '102 10:00 11:00 bravo HOME', '101 11:00 12:00 charlie OFFICE']])
})

test('only the comment changes: nothing else is sent differently, reserved or told to Jira', async () => {
  await start()
  const before = (await fixture()).day
  await button('Edit').nth(1).click()
  await field('Comment').fill('bravo, second round')
  await expect(form().locator('.re-review')).toHaveText('new comment')
  await save()
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(times(x.writes[0])).toEqual([times(before)[0], '102 10:00 11:00 bravo, second round HOME', times(before)[2]])
  expect([x.jira, x.reserved]).toEqual([[], []])
})

test('the same HRS task may not overlap itself: Save stays off and nothing is sent', async () => {
  await start()
  await button('Edit').last().click()
  await field('Start').fill('09:30')
  await expect(form().getByText('This time overlaps another report of the same HRS task (09:00–10:00).')).toBeVisible()
  await expect(button('Save')).toBeDisabled()
  // Another task may share the hours.
  await choose('discovery', /Discovery/)
  await expect(button('Save')).toBeEnabled()
  await field('Start').fill('12:30')
  await expect(form().getByText('End must be after start on the same day.')).toBeVisible()
  await expect(button('Save')).toBeDisabled()
  expect((await fixture()).writes).toEqual([])
})

test('a day that changed in HRS meanwhile is refused and stays as it is', async () => {
  await start()
  await button('Edit').first().click()
  await choose('payments', /Architecture/)
  const changed = [DAY[0], { ...DAY[1], comment: 'changed elsewhere' }, DAY[2]]
  await others(changed)
  await button('Save').click()
  await expect(notice()).toHaveText('This day changed since you opened it, so nothing was saved. Press Edit again.')
  await expect(form()).toHaveCount(0)
  let x = await fixture()
  expect(x.writes).toEqual([])
  expect(times(x.day)).toEqual(times(changed))
  // The change can also come in the moment between the last look and the write.
  await expect(dialog().getByText('changed elsewhere')).toBeVisible()
  await button('Edit').first().click()
  await choose('payments', /Architecture/)
  await set({ between: [DAY[0], DAY[1]] })
  await button('Save').click()
  await expect(notice()).toContainText('nothing was saved')
  x = await fixture()
  expect(times(x.day)).toEqual(times([DAY[0], DAY[1]]))
  expect(x.sync.filter(p => p.rows.some((r: any) => r.task_id === 102 && r.from_time === '09:00'))).toEqual([])
})

test('a change without an answer is looked up by itself, is never sent again, and keeps its shared task', async () => {
  await start({ lost: true, shared: shared() })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await button('Save').click()
  await expect(notice()).toHaveText('Report saved. Jira was not changed.')
  await expect(form()).toHaveCount(0)
  await expect.poll(async () => (await synced())?.map(r => [r.task_id, r.shared_fictive_task_id])).toEqual([[102, SHARED], [102, null], [101, null]])
  expect((await fixture()).writes).toHaveLength(1)
  // The day stays free.
  await set({ lost: false })
  await expect(button('Edit').first()).toBeEnabled()
  await expect(page.getByText(/HRS did not answer|locked/)).toHaveCount(0)
})

const shared = (extra: object = {}) => [{ id: SHARED, shared: true, virtual: true, customerName: 'Orchid Bank', projectName: 'Payments', name: 'Payments phase 2', jiraIssueKey: 'DEMO-7',
  hrsTaskIds: ['102'], assignedEmployees: [], plannedHours: null, cappedHours: 10, projectCappedHours: 100, status: 'in_progress', dependencies: [], createdAt: '2025-01-01T00:00:00Z', ...extra }]

test('a linked Jira worklog follows the report to the issue of the new customer', async () => {
  await start({ linked: true })
  await button('Edit').first().click()
  await choose('discovery', /Discovery/)
  await field('End').fill('09:30')
  await expect(form().locator('.re-review')).toContainText('Jira DEMO-1 → DEMO-2')
  await save()
  await expect(notice()).toHaveText('Report saved.')
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.jira.map(({ kind, issueKey, worklogId, seconds, comment, started }) => [kind, issueKey, worklogId ?? '', seconds ?? 0, comment ?? '', (started ?? '').slice(0, 16)])).toEqual([
    ['add', 'DEMO-2', '', 1800, 'alpha', date + 'T09:00'], ['delete', 'DEMO-1', '9001', 0, '', '']])
  expect(x.worklogs.map(w => w.issueKey)).toEqual(['DEMO-2'])
  const links = await page.evaluate(() => window.hrs.getJiraLoggedEntries())
  expect(Object.values(links).map(l => [l.issueKey, l.worklogId])).toEqual([['DEMO-2', x.worklogs[0].id], ['DEMO-2', x.worklogs[0].id]])
})

test('a Jira that is away is no error of an edit, and what it refuses for good is told with its reason', async () => {
  await start({ linked: true, fail: ['JIRA 502: <html><head><title>502 Bad Gateway</title></head></html>'] })
  await button('Edit').first().click()
  await choose('discovery', /Discovery/)
  await save()
  await expect(notice()).toHaveText('Saved in HRS. Jira gets it later.')
  await start({ linked: true, fail: ['JIRA 403: no'] })
  await button('Edit').first().click()
  await choose('discovery', /Discovery/)
  await save()
  await expect(notice()).toHaveText('Saved in HRS. Jira DEMO-1 stays as it is, because Jira DEMO-2 did not take the hours. This Jira account may not change it.')
  const waits = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.jira-edit.v1:')))
  expect(await waits()).toEqual([])
  expect((await fixture()).worklogs.map(w => w.issueKey)).toEqual(['DEMO-1'])
  // A worklog that may not be deleted: nothing is added beside it.
  await start({ linked: true, locked: true })
  await button('Edit').first().click()
  await choose('discovery', /Discovery/)
  await save()
  await expect(notice()).toHaveText('Saved in HRS. Jira DEMO-1 stays as it is. This Jira account may not change it.')
  const x = await fixture()
  expect([x.jira, x.worklogs.map(w => w.issueKey), await waits()]).toEqual([[], ['DEMO-1'], []])
})

test('a report whose move Jira refused keeps its worklog: moved back it is the only one, and deleted it is gone', async () => {
  const refused = async () => {
    await start({ linked: true, fail: ['JIRA 403: no'] })
    await button('Edit').first().click()
    await choose('discovery', /Discovery/)
    await save()
    await expect(notice()).toContainText('Jira DEMO-1 stays as it is, because Jira DEMO-2 did not take the hours.')
  }
  const links = () => page.evaluate(async () => [...new Set(Object.values(await window.hrs.getJiraLoggedEntries()).map(link => link.issueKey + '/' + link.worklogId))])
  await refused()
  expect(await links()).toEqual(['DEMO-1/9001'])
  await button('Edit').first().click()
  await choose('מומחה', /שעות מומחה/)
  await save()
  await expect(notice()).toHaveText('Report saved.')
  let x = await fixture()
  expect(x.jira.map(j => [j.kind, j.issueKey])).toEqual([['add', 'DEMO-2'], ['update', 'DEMO-1']])
  expect(x.worklogs.map(w => w.id)).toEqual(['9001'])
  expect(await links()).toEqual(['DEMO-1/9001'])
  await refused()
  await button('Delete').first().click()
  await expect(notice()).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked.')
  x = await fixture()
  expect([x.jira.map(j => [j.kind, j.issueKey]), x.worklogs, await links()]).toEqual([[['add', 'DEMO-2'], ['delete', 'DEMO-1']], [], []])
})

test('when Jira fails after the save, the next change of the report finishes Jira first', async () => {
  // The new worklog is there. The answer to the deletion of the old one is lost, and then Jira is away.
  await start({ linked: true, fail: [null, 'JIRA_DELETE_UNCERTAIN: Verify the result before retrying.', 'JIRA 500: try later'] })
  await button('Edit').first().click()
  await choose('discovery', /Discovery/)
  await save()
  await expect(notice()).toHaveText('Saved in HRS. Jira gets it later.')
  // Until Jira has followed, this report cannot be edited again: a second move would leave a worklog behind.
  await button('Edit').first().click()
  await field('Comment').fill('alpha, reviewed')
  await button('Save').click()
  await expect(form().getByRole('alert')).toContainText('Jira does not have the last change of this report yet. Jira is not available at the moment. Try again later.')
  await save()
  let x = await fixture()
  // The move, and then the new comment.
  expect(x.writes).toHaveLength(2)
  expect(x.jira.map(j => [j.kind, j.issueKey, j.retryUncertain ?? null])).toEqual([
    ['add', 'DEMO-2', null], ['delete', 'DEMO-1', false], ['delete', 'DEMO-1', true], ['delete', 'DEMO-1', true], ['update', 'DEMO-2', null]])
  expect(x.worklogs.map(w => w.issueKey)).toEqual(['DEMO-2'])
})

test('another task of the same customer keeps the worklog, a customer without an issue loses it', async () => {
  await start({ linked: true })
  await button('Edit').first().click()
  await choose('תמיכה', /תמיכה/)
  await expect(form().locator('.re-review')).toHaveText('שעות מומחה → תמיכה')
  await save()
  let x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.jira.map(j => [j.kind, j.worklogId])).toEqual([['update', '9001']])
  await start({ linked: true })
  await button('Edit').first().click()
  await choose('fern', /Workshop/)
  await expect(form().locator('.re-review')).toContainText('removed from Jira DEMO-1')
  await save()
  x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.jira.map(j => j.kind)).toEqual(['delete'])
  expect(x.worklogs).toEqual([])
})

test('a reached cap stops the move before anything is written; the full hours count there', async () => {
  // 09:30 of 10:00 are used. The report keeps its length of one hour, but the shared task would gain all of it.
  await start({ linked: true, shared: shared(), usedShared: 9.5 })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await button('Save').click()
  await expect(form().getByRole('alert')).toContainText('has 0:30 left of its 10:00 cap and needs 1:00.')
  await expect(field('Customer and task')).toHaveValue(/Payments phase 2/)
  let x = await fixture()
  expect(x.writes).toEqual([])
  expect([x.jira, x.reserved]).toEqual([[], []])
  expect(times(x.day)).toEqual(times(DAY))
  // The same for the cap of another project, and nothing is promised for a day before the shared task began.
  await start({ shared: [{ ...shared()[0], projectName: 'Mobile app', hrsTaskIds: ['999'], projectCappedHours: 40 }, ...shared({ id: SHARED.replace('c001', 'c003'), createdAt: dayjs(date).add(2, 'day').toISOString() })], usage: { 'Mobile app': 39.5 } })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await expect(form().locator('.re-review')).toContainText('not counted in the shared task, it starts ' + dayjs(date).add(2, 'day').format(dayjs(date).add(2, 'day').isSame(dayjs(), 'year') ? 'D MMM' : 'D MMM YYYY'))
  await choose('discovery', /Discovery/)
  await expect(form().locator('.re-review')).not.toContainText('not counted')
  await button('Save').click()
  await expect(form().getByRole('alert')).toContainText('Orchid Bank / Mobile app has 0:30 left of its 40:00 cap and needs 1:00.')
  x = await fixture()
  expect([x.writes, x.jira, x.reserved]).toEqual([[], [], []])
})

test('a move to a shared task holds its full hours, logs to its issue and counts there; moving back forgets it', async () => {
  await start({ shared: shared(), usedShared: 4, usage: { Payments: 20 } })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await expect(form().locator('.re-review')).toContainText('logged to Jira DEMO-7')
  await save()
  await expect(notice()).toHaveText('Report saved.')
  let x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.reserved.map(r => [r.customer, r.project, r.sharedTaskId, r.seconds])).toEqual([['Orchid Bank', 'Payments', SHARED, 3600]])
  expect(x.released).toEqual(['hold-1'])
  expect(x.jira.map(j => [j.kind, j.issueKey, j.seconds])).toEqual([['add', 'DEMO-7', 3600]])
  expect((await synced()).map(r => [r.task_id, r.task_name, r.shared_fictive_task_id])).toEqual([
    [102, 'Payments phase 2', SHARED], [102, 'Architecture', null], [101, 'שעות מומחה', null]])
  await expect(dialog().getByText('Payments phase 2')).toBeVisible()
  await button('Edit').first().click()
  await expect(field('Customer and task')).toHaveValue('Orchid Bank · Payments · Payments phase 2 · Shared')
  await choose('מומחה', /שעות מומחה/)
  await save()
  x = await fixture()
  expect(x.writes).toHaveLength(2)
  expect(times(x.day)).toEqual(times(DAY))
  expect((await synced()).map(r => [r.task_id, r.shared_fictive_task_id])).toEqual([[101, null], [102, null], [101, null]])
  expect(x.worklogs.map(w => w.issueKey)).toEqual(['DEMO-1'])
})

test('a shared task that is not loaded right now stays with its report when only the comment changes', async () => {
  await start({ shared: shared() })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await save()
  await expect(notice()).toHaveText('Report saved.')
  await set({ shared: [] })
  await open(3)
  await button('Edit').first().click()
  // Only the HRS task behind it is known.
  await expect(field('Customer and task')).toHaveValue('Orchid Bank · Payments · Architecture')
  await field('Comment').fill('alpha, reviewed')
  await save()
  await set({ shared: shared() })
  await open(3)
  await expect(dialog().locator('article').first()).toContainText('Payments phase 2')
  await expect(dialog().locator('article').first()).toContainText('alpha, reviewed')
  const x = await fixture()
  expect(x.writes).toHaveLength(2)
  expect(times(x.day)[0]).toBe('102 09:00 10:00 alpha, reviewed OFFICE')
})

test('when only the month copy fails, the save counts as saved, HRS is not written again and the copy follows', async () => {
  await start({ shared: shared(), offline: { day: date, times: 3 } })
  await button('Edit').first().click()
  await choose('payments phase', /Payments phase 2/)
  await save()
  await expect(notice()).toHaveText('Saved in HRS. Supabase gets it later.')
  // The next start repeats the copy by itself, with the new task and the new shared task.
  await open(3)
  await expect.poll(async () => (await synced())?.map(r => [r.task_id, r.shared_fictive_task_id]), { timeout: 15000 })
    .toEqual([[102, SHARED], [102, null], [101, null]])
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.jira.map(j => [j.kind, j.issueKey])).toEqual([['add', 'DEMO-7']])
})

test('inside one project a full cap does not stop an edit that adds no time, only one that does', async () => {
  const full = [{ ...shared()[0], id: SHARED.replace('c001', 'c002'), customerName: 'ספורט הדגמה', projectName: 'מכרז BI', name: 'Data phase', hrsTaskIds: ['999'], cappedHours: null, projectCappedHours: 40 }]
  await start({ shared: full, usage: { 'מכרז BI': 40 } })
  await button('Edit').first().click()
  await choose('תמיכה', /תמיכה/)
  await field('End').fill('10:30')
  await button('Save').click()
  await expect(form().getByRole('alert')).toContainText('has nothing left of its 40:00 cap and needs 0:30.')
  expect((await fixture()).writes).toEqual([])
  await field('End').fill('10:00')
  await expect(form().getByRole('alert')).toHaveCount(0)
  await save()
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(times(x.writes[0])[0]).toBe('104 09:00 10:00 alpha OFFICE')
  expect(x.reserved).toEqual([])
})

test('a refusal of HRS keeps the form with its values and says in plain words that nothing was saved', async () => {
  await start({ linked: true, refuse: 'HRS rejected the save (400).' })
  await button('Edit').first().click()
  await choose('payments', /Architecture/)
  await field('End').fill('09:45')
  await button('Save').click()
  await expect(form().getByRole('alert')).toHaveText('HRS rejected the save. Nothing was saved.')
  await expect(field('End')).toHaveValue('09:45')
  await expect(field('Customer and task')).toHaveValue('Orchid Bank · Payments · Architecture')
  await set({ refuse: 'AUTH_REQUIRED' })
  await button('Save').click()
  await expect(form().getByRole('alert')).toHaveText('HRS ended the sign-in. Sign in again. Nothing was saved.')
  const x = await fixture()
  // Two clicks, two refused attempts, nothing in HRS, Jira or the month copy.
  expect(x.writes).toHaveLength(2)
  expect(times(x.day)).toEqual(times(DAY))
  expect([x.jira, x.sync.filter(p => p.startDate === date && p.rows.some((r: any) => r.to_time === '09:45'))]).toEqual([[], []])
  expect(x.worklogs.map(w => w.issueKey)).toEqual(['DEMO-1'])
})

test('a report without a start and end keeps its task; its hours and comment change in one write', async () => {
  await start({ rows: [row(106, '09:00', '18:00', 'day off'), DAY[1]], hoursOnly: 0, noDetails: true })
  // Without the original times nothing can be changed.
  await button('Edit').first().click()
  await expect(form().getByRole('alert')).toHaveText('HRS is not available at the moment. Try again later.')
  await expect(form().getByText('The original hours could not be checked. Nothing was changed.')).toBeVisible()
  await expect(field('Comment')).toBeDisabled()
  await expect(button('Save')).toBeDisabled()
  await button('Cancel').click()
  await set({ noDetails: false })
  await button('Edit').first().click()
  await expect(field('Hours')).toHaveValue('09:00')
  await expect(field('Start')).toHaveCount(0)
  await expect(field('Customer and task')).toBeDisabled()
  await expect(form().getByText('HRS keeps only the hours of this report, so its task cannot be changed here.')).toBeVisible()
  await field('What should change?').fill('4.5h, comment: half a day off')
  await page.keyboard.press('Enter')
  await expect(field('Hours')).toHaveValue('04:30')
  await expect(form().locator('.re-review')).toContainText('9:00 → 4:30')
  await save()
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(x.writes[0].map(r => [r.taskId, r.from, r.to, r.hours_HHMM, r.hours, r.comment])).toEqual([
    [106, '', '', '04:30', 4.5, 'half a day off'], [102, '10:00', '11:00', '01:00', 1, 'bravo']])
})

test('a day of the previous month is moved in its own month, and that month stays open', async () => {
  const before = dayjs(date).subtract(1, 'month').format('YYYY-MM-DD')
  await others(DAY, before)
  await start()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Previous month', exact: true }).click()
  await expect(page.locator('.tray-month-label')).toHaveText(dayjs(before).format('MMMM YYYY'))
  await expect(dayButton()).toHaveClass(/has-reports/)
  await dayButton().click({ button: 'right' })
  await expect(dialog()).toContainText(dayjs(before).format(dayjs(before).isSame(dayjs(), 'year') ? 'ddd D MMM' : 'ddd D MMM YYYY'))
  await button('Edit').last().click()
  await choose('payments', /Architecture/)
  await save()
  await expect(notice()).toHaveText('Report saved.')
  const x = await fixture()
  expect(x.writes.map(times)).toEqual([['101 09:00 10:00 alpha OFFICE', '102 10:00 11:00 bravo HOME', '102 11:00 12:00 charlie OFFICE']])
  // This month's day 12 is untouched, and the day is synced under its own date.
  expect(times(x.day)).toEqual(times(DAY))
  expect((await synced(before)).map(r => [r.report_date, r.task_id])).toEqual([[before, 101], [before, 102], [before, 102]])
  await expect(page.locator('.tray-month-label')).toHaveText(dayjs(before).format('MMMM YYYY'))
})

test('Save pressed twice writes once, and Save right after typing does not use an unseen sentence', async () => {
  await start()
  await button('Edit').first().click()
  await field('What should change?').fill('09:00-09:30')
  const spot = (await button('Save').boundingBox())!
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2)
  await page.waitForTimeout(400)
  await expect(field('End')).toHaveValue('10:00')
  expect((await fixture()).writes).toEqual([])
  await form().getByRole('button', { name: 'Fill' }).click()
  await expect(field('End')).toHaveValue('09:30')
  await button('Save').dblclick()
  await expect(form()).toHaveCount(0)
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(times(x.day)[0]).toBe('101 09:00 09:30 alpha OFFICE')
})

test('the local model is asked once and only about a free comment; it can neither invent nor save', async () => {
  const asked = () => app.evaluate(() => (globalThis as any).fixture.asked)
  await start({ model: { customer: '', project: '', task: '', note: 'something invented' } })
  await button('Edit').first().click()
  const say = async (text: string) => {
    await field('What should change?').fill(text)
    await page.keyboard.press('Enter')
  }
  await say('comment: 30 minutes of buffer for Orchid Bank')
  await expect(field('Comment')).toHaveValue('30 minutes of buffer for Orchid Bank')
  await say('add 30 minutes')
  await expect(field('End')).toHaveValue('10:30')
  expect(await asked()).toEqual([])
  await say('fixed the login page')
  await expect(field('Comment')).toHaveValue('fixed the login page')
  await expect.poll(asked).toEqual(['fixed the login page'])
  await expect(button('Save')).toBeEnabled()
  await expect(field('Comment')).toHaveValue('fixed the login page')
  expect((await fixture()).writes).toEqual([])
  await save()
  const x = await fixture()
  expect(x.writes).toHaveLength(1)
  expect(times(x.day)[0]).toBe('101 09:00 10:30 fixed the login page OFFICE')
})

test('names that fit several tasks or none ask for a choice and save nothing', async () => {
  await start()
  await button('Edit').first().click()
  await field('What should change?').fill('move to Orchid Bank, until 10:15')
  await page.keyboard.press('Enter')
  await expect(form().getByText(/2 tasks match/)).toBeVisible()
  await expect(page.getByRole('option')).toHaveCount(2)
  await expect(field('End')).toHaveValue('10:15')
  await expect(button('Save')).toBeDisabled()
  await page.getByRole('option', { name: /Discovery/ }).click()
  await expect(button('Save')).toBeEnabled()
  await field('What should change?').fill('move to Quartz Museum')
  await page.keyboard.press('Enter')
  await expect(form().getByText(/No task matches/)).toBeVisible()
  await expect(button('Save')).toBeDisabled()
  await field('What should change?').fill('')
  await expect(button('Save')).toBeEnabled()
  await page.keyboard.press('Escape')
  expect((await fixture()).writes).toEqual([])
})

test('a day with two reports shows the whole form without scrolling, also with long Hebrew names', async () => {
  await start({ rows: DAY.slice(0, 2) })
  await button('Edit').first().click()
  await field('What should change?').fill('להעביר ל-Orchid Bank Discovery, 09:00-10:30, הערה: ' + 'בדיקת נתונים ארוכה מאוד '.repeat(5))
  await page.keyboard.press('Enter')
  await expect(button('Save')).toBeEnabled()
  const box = await dialog().evaluate(node => {
    // The window is as high as the screen behind it, so the form counts and not the end of the list below it.
    const body = node.querySelector('.tray-day-editor-body')!.getBoundingClientRect(), edge = node.getBoundingClientRect(), form = node.querySelector('.re-form')!.getBoundingClientRect()
    const text = [...node.querySelectorAll('.tu *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent!.trim()))
    return { form: form.top >= body.top && form.bottom <= body.bottom, bottom: edge.bottom <= innerHeight, wide: [...node.querySelectorAll('.tu *')].filter(e => e.getBoundingClientRect().right > edge.right).length,
      small: text.filter(e => parseFloat(getComputedStyle(e).fontSize) < 11).length, low: [...node.querySelectorAll('.tu button')].filter(e => e.getBoundingClientRect().height < 24).length }
  })
  expect(box).toEqual({ form: true, bottom: true, wide: 0, small: 0, low: 0 })
})

test('in a long day the whole form comes into view; Escape closes the list first, then the dialog', async () => {
  const times = ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30']
  await start({ rows: times.slice(0, 9).map((from, i) => row(i % 2 ? 102 : 103, from, times[i + 1], 'part ' + (i + 1))) })
  await button('Edit').last().click()
  await expect(field('Comment')).toHaveValue('part 9')
  await expect(button('Save')).toBeInViewport({ ratio: 1 })
  await expect(field('What should change?')).toBeInViewport({ ratio: 1 })
  await field('Customer and task').click()
  await expect(page.getByRole('option').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  await expect(form()).toBeVisible()
  // The keyboard alone: search, take the first match, and Cancel gives the focus back to Edit.
  await field('Customer and task').fill('fern')
  await expect(page.getByRole('option')).toHaveText([/^Workshop/])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(field('Customer and task')).toHaveValue('Fern Clinic · Rollout · Workshop')
  await button('Cancel').click()
  await expect(button('Edit').last()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog()).toHaveCount(0)
  expect((await fixture()).writes).toEqual([])
})
