import { expect, test, type Page } from '@playwright/test'
import { build } from 'esbuild'
import dayjs from 'dayjs'
import { changedRoutes } from '../../src/reportRouting'
import { button, day, days, lastMonth, month, pickDay, preview, row, run, smart, tab, type Ctx } from './saving-app'

// One person reports on two computers, or here and on the phone. HRS and the team data are the same for both, and what a
// computer keeps for itself is not. The shared task of a report is no part of HRS, so each computer learns it from the team.
test.setTimeout(180_000)
const TASK = '00000000-0000-4000-8000-000000000001', OTHER = '00000000-0000-4000-8000-000000000002'
const shared = [{ projectName: 'Portal' }, { id: OTHER, name: 'Search page', projectName: 'Portal', jiraIssueKey: 'DEMO-8' }]

/** The team server with the rules of the app itself for what is written, changed and removed. */
async function team({ app, page }: Ctx) {
  const { outputFiles } = await build({ entryPoints: ['src/personalReportInventory.ts'], bundle: true, write: false, format: 'iife', globalName: 'inventory' })
  await app.evaluate(({ ipcMain }, code) => {
    const plan = new Function(code + '; return inventory.planPersonalWrites')()
    const x = Object.assign((globalThis as any).fixture, { rows: [], refused: 0, reads: 0, slowRead: 0, readFails: false })
    ipcMain.removeHandler('supabase:syncWorkReports')
    ipcMain.handle('supabase:syncWorkReports', (_e, p: any) => {
      const covered = new Set(p.coveredDates), existing = x.rows.filter((r: any) => covered.has(r.report_date))
      const rows = p.rows.map((r: any) => JSON.parse(JSON.stringify(r)))
      for (const r of rows) {
        const old = existing.find((o: any) => o.id === r.id)
        if (!r.shared_fictive_task_id && old?.shared_fictive_task_id) Object.assign(r, { shared_fictive_task_id: old.shared_fictive_task_id, task_name: old.task_name })
      }
      const made = plan(rows, existing, 'fixture-id', covered)
      if (made.review) { x.refused++; throw Error(`Ownership review required: ${made.review} reports need verification. No changes were applied.`) }
      const gone = new Set([...made.stale, ...made.updates.map((r: any) => r.id)])
      x.rows = [...x.rows.filter((r: any) => !gone.has(r.id)), ...[...made.creates, ...made.updates].map(r => ({ ...r, synced_by: 'fixture-id' }))]
      x.sync.push({ start: p.startDate, end: p.endDate, rows: [] })
      return { synced: rows.length }
    })
    ipcMain.removeHandler('supabase:getWorkReports')
    ipcMain.handle('supabase:getWorkReports', async (_e, from: string, to: string) => {
      x.reads++
      if (x.readFails) throw Error('The team data does not answer.')
      await new Promise(done => setTimeout(done, x.slowRead))
      return x.rows.filter((r: any) => r.report_date >= from && r.report_date <= to)
    })
  }, outputFiles[0].text)
  await page.reload()
}
const inTeam = async ({ get }: Ctx, date = days[0]) => (await get()).rows.filter((r: any) => r.report_date === date)
  .map((r: any) => [r.task_name, r.shared_fictive_task_id === TASK ? 'A' : r.shared_fictive_task_id === OTHER ? 'B' : 'plain', r.seconds / 60].join(' ')).sort()

/** Goes to the other computer: what this one keeps is put aside, and the other one starts with its own. */
const computers = ({ page }: Ctx) => {
  let aside: Record<string, string> = {}
  return async () => {
    aside = await page.evaluate(next => {
      const mine = { ...localStorage }
      localStorage.clear()
      for (const [name, value] of Object.entries(next)) localStorage.setItem(name, value)
      return mine
    }, aside)
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await lastMonth(page)
  }
}
const log = async (page: Page, words: string) => {
  await tab(page, 'Log').click()
  await preview(page, `${words} ${dayjs(days[0]).format('D.M.YYYY')}`)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 30_000 })
}
const edit = async (page: Page) => {
  await tab(page, 'Log').click()
  await pickDay(page, days[0])
  await button(page, 'Edit reports').click()
}
/** Where the reports of the day belong, as the day view says it. */
const named = async (page: Page) => {
  await edit(page)
  await expect(page.locator('.re-report').first()).toBeVisible()
  const names = (await page.locator('.re-where').allInnerTexts()).map(text => text.split('·').pop()!.trim().replace(/\s+/g, ' '))
  await page.keyboard.press('Escape')
  return names
}
const change = async (page: Page, words: string) => {
  await edit(page)
  await button(page, 'Edit').first().click()
  const form = page.locator('.re-form')
  await form.getByLabel('What should change?').fill(words)
  await page.keyboard.press('Enter')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0, { timeout: 30_000 })
  await page.keyboard.press('Escape')
}

test('a report in a shared task stays there when the same person goes on at another computer', async () => run({ shared, noTimes: true }, async ctx => {
  const { page, get } = ctx
  await team(ctx)
  await lastMonth(page)
  const other = computers(ctx)
  await log(page, 'Acme Launch page 9-10 standup')
  await expect.poll(() => inTeam(ctx)).toEqual(['Launch page A 60'])

  // The second computer names the report after its shared task, and what is reported there leaves it alone.
  await other()
  await expect.poll(() => named(page)).toEqual(['Launch page 09:00–10:00'])
  await log(page, 'Northwind 11-12 mail')
  await expect.poll(() => inTeam(ctx)).toEqual(['Launch page A 60', 'Triage plain 60'])
  await change(page, '9-10:30')
  await expect.poll(() => inTeam(ctx)).toEqual(['Launch page A 90', 'Triage plain 60'])

  // Back at the first one: what was changed meanwhile is there, and a move to another shared task reaches the other one.
  await other()
  await expect.poll(() => named(page)).toEqual(['Launch page 09:00–10:30', 'Triage 11:00–12:00'])
  await change(page, 'move to Search page')
  await expect.poll(() => inTeam(ctx)).toEqual(['Search page B 90', 'Triage plain 60'])
  await other()
  await expect.poll(() => named(page)).toEqual(['Search page 09:00–10:30', 'Triage 11:00–12:00'])

  expect((await get()).refused).toBe(0)
}))

test('the copy of today that the app makes by itself does not undo what was changed on the phone', async () => run({ shared, noTimes: true }, async ctx => {
  const { page, app, web, set, get } = ctx
  const today = dayjs().format('YYYY-MM-DD')
  await web(today, [row(101, '09:00', '10:00', 'standup')])
  await team(ctx)
  await expect.poll(() => inTeam(ctx, today), { timeout: 30_000 }).toEqual(['Design sync plain 60'])
  await expect.poll(() => page.evaluate(() => window.hrs.getPendingReportSyncMonths())).toEqual([])
  const moveOnPhone = (to: string, name: string) => app.evaluate((_e, { to, name }) => {
    const x = (globalThis as any).fixture
    x.rows = x.rows.map((r: any) => ({ ...r, id: r.id.replace(/\|(website revamp|portal)\|/, '|portal|'), project: 'Portal', shared_fictive_task_id: to, task_name: name, from_time: '09:00', to_time: '10:00' }))
    x.sync = []
  }, { to, name })
  for (const [to, name, said] of [[TASK, 'Launch page', 'Launch page A 60'], [OTHER, 'Search page', 'Search page B 60']] as const) {
    await moveOnPhone(to, name)
    await set({ slowRead: 1500 })
    await page.reload()
    await expect.poll(async () => (await get()).sync.length, { timeout: 30_000 }).toBeGreaterThan(0)
    expect(await inTeam(ctx, today)).toEqual([said])
    await expect.poll(() => page.evaluate(() => window.hrs.getPendingReportSyncMonths())).toEqual([])
  }
  // The team data cannot be read, so what was moved meanwhile is not known here: nothing goes out until it is.
  await moveOnPhone(TASK, 'Launch page')
  await set({ readFails: true, slowRead: 0 })
  const { reads } = await get()
  await page.reload()
  await expect.poll(async () => (await get()).reads).toBeGreaterThan(reads)
  await page.waitForTimeout(1500)
  expect((await get()).sync).toEqual([])
  await set({ readFails: false })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.webContents.send('app:trayOpened')))
  await expect.poll(async () => (await get()).sync.length).toBeGreaterThan(0)
  expect(await inTeam(ctx, today)).toEqual(['Launch page A 60'])
  expect((await get()).refused).toBe(0)
}))

test('of two equal reports the one in a shared task is deleted, and the team data follows', async () => run({ shared, noTimes: true }, async ctx => {
  const { page, web, get } = ctx
  await team(ctx)
  await lastMonth(page)
  await web(days[0], [row(101, '09:00', '10:00', 'Launch page standup')])
  await log(page, 'Acme Launch page 10-11 standup')
  await expect.poll(() => inTeam(ctx)).toEqual(['Design sync plain 60', 'Launch page A 60'])
  expect((await get()).rows.filter((r: any) => r.report_date === days[0]).map((r: any) => r.comment)).toEqual(['Launch page standup', 'Launch page standup'])
  await edit(page)
  await page.evaluate(() => { window.confirm = () => true })
  await button(page, 'Delete').nth(1).click()
  await expect.poll(() => inTeam(ctx)).toEqual(['Design sync plain 60'])
  expect((await get()).refused).toBe(0)
}))

test('only what was changed is written over the newest links to shared tasks', () => {
  const was = { a: 'A', b: 'B', c: 'C' }
  expect(changedRoutes(was, { a: 'A', b: 'other', d: 'D' })({ ...was, late: 'E' })).toEqual({ a: 'A', b: 'other', d: 'D', late: 'E' })
  // What somebody else took away meanwhile does not come back with it.
  expect(changedRoutes(was, was)({ b: 'B', c: 'newer' })).toEqual({ b: 'B', c: 'newer' })
})

test('a copy that is tried again takes along the shared task of a report that came meanwhile', async () => run({ shared, noTimes: true }, async ctx => {
  const { app, page, get } = ctx
  await team(ctx)
  await lastMonth(page)
  await page.evaluate(() => { window.confirm = () => true })
  // The first copies fail, each after a moment. So the first report is still being tried again when the second one is saved.
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, copy = (ipcMain as any)._invokeHandlers.get('supabase:syncWorkReports')
    let failures = 3
    ipcMain.removeHandler('supabase:syncWorkReports')
    ipcMain.handle('supabase:syncWorkReports', async (event, p: any) => {
      await new Promise(done => setTimeout(done, 300))
      if (failures-- > 0) throw Error('Fixture sync offline')
      x.copies = (x.copies ?? 0) + 1
      return copy(event, p)
    })
  })
  const date = dayjs(days[0]).format('D.M.YYYY')
  await preview(page, `Acme Launch page 9-10 ${date}, standup\nAcme Search page 10-11 ${date}, review`)
  await button(page, 'Log 2 reports').click()
  await expect.poll(async () => (await get()).posts.length, { timeout: 30_000 }).toBe(2)
  await expect.poll(async () => (await get()).copies, { timeout: 30_000 }).toBeGreaterThan(0)
  await page.waitForTimeout(4000)
  expect(await inTeam(ctx)).toEqual(['Launch page A 60', 'Search page B 60'])
  expect(await page.evaluate(() => window.hrs.getPendingReportSyncMonths())).toEqual([])
}))

test('a report of the other computer that is changed here while the team data cannot be read keeps its shared task', async () => run({ shared, noTimes: true }, async ctx => {
  const { page, set, get } = ctx
  await team(ctx)
  await lastMonth(page)
  await log(page, 'Acme Launch page 9-10 standup')
  await expect.poll(() => inTeam(ctx)).toEqual(['Launch page A 60'])
  await set({ readFails: true })
  await computers(ctx)()
  await change(page, '9-10:30')
  await expect.poll(() => inTeam(ctx)).toEqual(['Launch page A 90'])
  expect((await get()).refused).toBe(0)
}))

test('a report of which HRS does not say the times reaches the team without them', async () => run({ noTimes: true }, async ctx => {
  const { page, app, web } = ctx
  const today = dayjs().format('YYYY-MM-DD')
  await web(today, [row(101, '09:00', '10:00', 'standup')])
  // The day is answered with the tasks alone.
  await app.evaluate(({ ipcMain }, tasks) => { ipcMain.removeHandler('hrs:getWorkLogs'); ipcMain.handle('hrs:getWorkLogs', () => tasks) },
    await page.evaluate(() => window.hrs.getWorkLogs()))
  await team(ctx)
  await expect.poll(() => inTeam(ctx, today), { timeout: 30_000 }).toEqual(['Design sync plain 60'])
}))
