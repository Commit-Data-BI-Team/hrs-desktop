import { expect, test, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { dayName } from '../../src/settingsMatters'
import { JIRA_WAITS, jiraSideOf, withJiraLoggedEntryAliases, worklogNow, type Said, type Worklog } from '../../src/jiraLinks'
import { button, days, lastMonth, pickDay, preview, row, run, smart, tab, type Ctx } from './saving-app'

// Somebody corrected or deleted a worklog in Jira, or changed the report on the HRS website. The report can still be changed and deleted
// here, and a worklog is only ever touched while it says what its report says. Invented data only.
const date = '2026-12-15'
const report = (from: string, to: string, comment = 'שוטף', taskId = 101) => ({ taskId, comment, from, to, reporting_from: 'OFFICE', projectInstance: 'Website revamp',
  hours_HHMM: new Date(Date.parse(`${date}T${to}Z`) - Date.parse(`${date}T${from}Z`)).toISOString().slice(11, 16) })
const said = (r: ReturnType<typeof report>): Said => ({ started: r.from ? `${date}T${r.from}:00.000` : null, comment: r.comment,
  seconds: (Number(r.hours_HHMM.slice(0, 2)) * 60 + Number(r.hours_HHMM.slice(3))) * 60 })
const log = (id: string, r: ReturnType<typeof report>, more: object = {}) => ({ id, issueKey: 'DEMO-7', authorId: 'me', ...said(r), ...more }) as Worklog & { issueKey: string }
const linked = (r: ReturnType<typeof report>, id = '1', all = {}) => withJiraLoggedEntryAliases(all, r, date, { issueKey: 'DEMO-7', worklogId: id, loggedAt: 'now' })
type Its = Partial<Parameters<typeof jiraSideOf>[2]> & { logs?: (Worklog & { issueKey: string })[]; fails?: string; wide?: boolean }
/** What Jira has for this report, in short: 'target 1', 'ask DEMO-7', 'left DEMO-7', 'nothing', and whether its link is dropped. */
async function side(r: ReturnType<typeof report>, { logs = [], fails, wide, ...its }: Its) {
  const reads: string[] = []
  const found = await jiraSideOf(r, date, { links: {}, others: [], changing: [], said: said(r), ...its }, {
    issue: async (issue, own) => { reads.push(issue + (own ? ' own' : ' all')); if (fails) throw Error(fails); return logs.filter(l => l.issueKey === issue && (!own || l.authorId === 'me')) },
    ...(wide ? { day: async () => { reads.push('day'); return logs.filter(l => l.authorId === 'me') } } : {})
  })
  const { target, link, ask, left = [] } = found
  return { reads, ask, found: target ? `target ${target.worklogId} of ${target.authorId}` : ask ? 'ask' : left.length ? 'left ' + left : 'nothing', link: link?.worklogId }
}
const nine = report('09:00', '12:00')

test('the stored number finds the worklog, and it is touched only while it says what the report says', async () => {
  const links = linked(nine)
  expect(await side(nine, { links, logs: [log('1', nine), log('2', nine)] })).toEqual({ reads: ['DEMO-7 own'], ask: undefined, found: 'target 1 of me', link: '1' })
  // Jira gives the time in another zone, and spaces mean nothing.
  const weekly = report('09:00', '12:00', 'Weekly  status '), abroad = new Date(`${date}T09:00:00`).toISOString()
  expect((await side(weekly, { links: linked(weekly), logs: [log('1', weekly, { comment: 'Weekly status', started: abroad })] })).found).toBe('target 1 of me')
  for (const other of [{ seconds: 7200 }, { comment: 'Workshop' }, { started: `${date}T09:15:00.000` }, { started: '2026-12-16T09:00:00.000' }])
    expect(await side(nine, { links, logs: [log('1', nine, other)] })).toMatchObject({ found: 'ask', link: '1', ask: 'Jira has other times or another comment for this report (DEMO-7).' })
  // Corrected in Jira first, then the same here: nothing of it is overwritten. When the report goes to another task, the worklog would be deleted.
  const shorter = report('09:00', '11:00'), logs = [log('1', shorter)]
  expect((await side(nine, { links, logs, next: said(shorter) })).found).toBe('target 1 of me')
  expect((await side(nine, { links, logs })).found).toBe('ask')
})

test('on a computer in another time zone a report finds its worklog by what the clock said', async () => {
  const links = linked(nine), logs = [log('1', nine, { started: `${date}T09:00:00.000+0200` })]
  const there = (time: string) => side(nine, { links, logs, said: { ...said(nine), started: `${date}T${time}:00.000-0500` } })
  expect(await there('09:00')).toMatchObject({ found: 'target 1 of me', ask: undefined })
  expect((await there('10:00')).found).toBe('ask')
})

test('a worklog that is gone needs nothing in Jira; what cannot be known is asked, and a failure is not an answer', async () => {
  const links = linked(nine)
  expect(await side(nine, { links })).toEqual({ reads: ['DEMO-7 own', 'DEMO-7 all'], ask: undefined, found: 'nothing', link: '1' })
  // Deleted and written again by hand.
  expect((await side(nine, { links, logs: [log('5', nine)] })).ask).toBe('Jira has a worklog that may belong to this report (DEMO-7).')
  expect((await side(nine, { links, logs: [log('5', report('09:00', '11:00'))] })).found).toBe('left DEMO-7')
  // It belongs to another Jira account, or Jira does not show the issue any more.
  expect(await side(nine, { links, logs: [log('1', nine, { authorId: 'somebody' })] })).toMatchObject({ found: 'ask', link: '1' })
  expect((await side(nine, { links, fails: 'JIRA 404: Issue does not exist' })).ask).toBe('Jira does not show DEMO-7 any more.')
  for (const fails of ['JIRA_REQUEST_TIMEOUT', 'fetch failed', 'JIRA 503: later', 'JIRA_AUTH_REQUIRED']) await expect(side(nine, { links, fails })).rejects.toThrow(fails)
  // The app itself still has to change it.
  await expect(side(nine, { links, changing: ['1'], logs: [log('1', nine)] })).rejects.toThrow(JIRA_WAITS)
})

test('a worklog of another report of the day is never the one of this report', async () => {
  const links = linked(nine), noon = report('12:00', '15:00', 'שוטף', 102), mine = log('1', nine)
  // An ordinary report of a customer who is in Jira, with the same length and comment as the report that is logged there.
  expect(await side(noon, { links, others: [nine], logs: [mine], wide: true })).toMatchObject({ reads: ['day'], found: 'nothing', link: undefined })
  // The same task twice on one day: only the first one is in Jira.
  const later = report('14:00', '17:00')
  expect(await side(later, { links, others: [nine], logs: [mine], wide: true })).toMatchObject({ found: 'nothing', link: undefined })
  expect(await side(nine, { links, others: [later], logs: [mine], wide: true })).toMatchObject({ found: 'target 1 of me' })
  // Nobody knows this one: at the same time it may be the worklog of the report, at another time it is only mentioned.
  expect((await side(noon, { links, others: [nine], logs: [mine, log('8', noon, { issueKey: 'DEMO-9' })], wide: true })).ask).toContain('(DEMO-9)')
  expect((await side(noon, { links, others: [nine], logs: [mine, log('8', report('08:00', '11:00'), { issueKey: 'DEMO-9' })], wide: true })).found).toBe('left DEMO-9')
  // Without its customer in Jira nothing is read. A shared task has an issue of its own.
  expect((await side(noon, { links, others: [nine], logs: [log('8', noon)] })).reads).toEqual([])
  expect((await side(noon, { issue: 'DEMO-7', logs: [log('8', noon)] })).found).toBe('ask')
  expect((await side(noon, { issue: 'DEMO-7', logs: [log('8', noon, { comment: 'Workshop' })] })).found).toBe('left DEMO-7')
})

test('of two equal reports the one that stays keeps the worklog; a report that was changed on the website asks', async () => {
  const links = linked(nine), logs = [log('1', nine)]
  expect(await side(nine, { links, others: [{ ...nine }], logs })).toEqual({ reads: [], ask: undefined, found: 'nothing', link: undefined })
  expect((await side(nine, { links, others: [], logs })).found).toBe('target 1 of me')
  const [reworded, moved, hours] = [report('09:00', '12:00', 'Planning'), report('10:00', '13:00'), { ...nine, from: '', to: '' }]
  for (const changed of [reworded, moved, hours]) {
    expect(await side(changed, { links, logs })).toMatchObject({ found: 'ask', link: '1' })
    // Never the worklog itself, also when it says the same now.
    expect((await side(changed, { links, logs: [log('1', changed)] })).found).toBe('ask')
    expect(await side(changed, { links })).toMatchObject({ found: 'nothing', link: '1' })
  }
  // A link of an old version without a number finds nothing by itself.
  const old = withJiraLoggedEntryAliases({}, nine, date, { issueKey: 'DEMO-7', loggedAt: 'then' })
  expect((await side(nine, { links: old, logs })).found).toBe('ask')
  expect((await side(nine, { links: old })).found).toBe('nothing')
})

test('a change that waited does not touch a worklog that was corrected in the meantime', async () => {
  const issue = (...logs: Worklog[]) => ({ issue: async () => logs })
  const { target } = await jiraSideOf(nine, date, { links: linked(nine), others: [], changing: [], said: said(nine) }, issue(log('1', nine)))
  const later = report('09:00', '10:00'), next = said(later)
  expect(JSON.stringify(target)).not.toContain('שוטף')
  expect(await worklogNow(target!, issue(log('1', nine)), next)).toBe('same')
  expect(await worklogNow(target!, issue(log('1', later)), next)).toBe('same')
  expect(await worklogNow(target!, issue(log('1', report('09:00', '11:00'))), next)).toBe('changed')
  expect(await worklogNow(target!, issue(), next)).toBe('gone')
  expect(await worklogNow(target!, { issue: async () => { throw Error('JIRA 404: no') } })).toBe('hidden')
  // Version 1.0.30 did not note what it said.
  expect(await worklogNow({ ...target!, mark: undefined }, issue(log('1', later)))).toBe('same')
})

test.describe('in the window', () => {
  test.setTimeout(150_000)
  const day = days[0], dialog = (page: Page) => page.getByRole('dialog'), says = (page: Page) => dialog(page).getByRole('status')
  const press = (page: Page, name: string, n = 0) => dialog(page).getByRole('button', { name, exact: true }).nth(n).click()
  /** The first question is the one before every deletion. */
  const answer = (page: Page, ...yes: boolean[]) => page.evaluate(yes => {
    const asked: string[] = [], left = [...yes]
    Object.assign(window, { asked, confirm: (text: string) => { asked.push(text); return left.shift() ?? true } })
  }, yes)
  const asked = (page: Page) => page.evaluate(() => (window as any).asked as string[])
  const links = (page: Page) => page.evaluate(async () => Object.values(await window.hrs.getJiraLoggedEntries()).map(link => link.worklogId))
  async function logged({ page, get }: Ctx) {
    await lastMonth(page)
    await pickDay(page, day)
    await preview(page, 'Acme Launch page 9-12, שוטף')
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect.poll(async () => (await get()).worklogs.filter((w: any) => w.authorId === 'me').length).toBe(1)
    await expect(smart(page)).toContainText('Report saved')
    await button(page, 'Close Smart Log').click()
    await button(page, 'Edit reports').click()
  }
  const correct = async ({ get, set }: Ctx, change: object | null) => {
    const { worklogs } = await get()
    await set({ worklogs: change ? worklogs.map((w: any) => ({ ...w, ...change })) : [] })
  }

  // Two reports of the day that are in Jira already, each with its worklog.
  const slides = report('09:00', '12:00'), triage = { ...report('14:00', '15:00', 'Triage', 102), projectInstance: 'Core platform' }
  const inJira = {
    held: { [day]: [slides, triage].map(r => row(r.taskId, r.from, r.to, r.comment)) },
    worklogs: ([['7', 'DEMO-7', slides, 10800], ['8', 'DEMO-8', triage, 3600]] as const).map(([id, issueKey, r, seconds]) => ({ id, issueKey, authorId: 'me', started: `${day}T${r.from}:00.000`, seconds, comment: r.comment }))
  }
  const linkAll = (page: Page) => page.evaluate(links => { localStorage.clear(); return window.hrs.setJiraLoggedEntries(links) }, ([['7', slides], ['8', triage]] as const)
    .reduce((all, [id, r]) => withJiraLoggedEntryAliases(all, r, day, { issueKey: 'DEMO-' + id, worklogId: id, loggedAt: 'now' }), {}))

  test('an edit and a deletion go on after the worklog was corrected or deleted in Jira', async () => run({ shared: [{}] }, async ctx => {
    const { page, get, hours } = ctx
    await logged(ctx)
    await correct(ctx, { seconds: 7200 })
    const [{ id }] = (await get()).worklogs, edit = async (end: string) => {
      await press(page, 'Edit')
      await dialog(page).getByLabel('End', { exact: true }).fill(end)
      await press(page, 'Save')
    }
    await answer(page, false)
    await edit('13:00')
    await expect(dialog(page).getByRole('alert')).toHaveText('Nothing was saved.')
    expect(await asked(page)).toEqual(['Jira has other times or another comment for this report (DEMO-7).\nChange HRS only, and leave Jira as it is?'])
    expect((await hours())[day]).toEqual(['101 09:00 12:00 שוטף'])
    await press(page, 'Cancel')
    // What Jira has already is not asked.
    await answer(page)
    await edit('11:00')
    await expect(says(page)).toHaveText('Report saved.')
    expect(await asked(page)).toEqual([])
    expect(await links(page)).toEqual([id, id])
    // It is corrected once more, and now only HRS changes. The report goes on without a worklog.
    await correct(ctx, { comment: 'Workshop' })
    await edit('13:00')
    await expect(says(page)).toHaveText('Report saved.')
    expect(await asked(page)).toHaveLength(1)
    expect((await hours())[day]).toEqual(['101 09:00 13:00 שוטף'])
    expect(await links(page)).toEqual([])
    await correct(ctx, null)
    await press(page, 'Delete')
    await expect(says(page)).toHaveText('Deleted from HRS and the team data, and from Jira where it was linked.')
    expect((await hours())[day]).toEqual([])
    expect((await get()).jira.filter((call: any) => call.kind !== 'add').map((call: any) => [call.kind, call.seconds])).toEqual([['update', 7200]])
  }))

  test('a report is deleted in HRS only when its worklog was corrected, and without a question when it is gone', async () => {
    for (const gone of [false, true]) await run({ shared: [{}], worklogs: [{ id: '7', issueKey: 'DEMO-7', authorId: 'somebody', started: day + 'T09:00:00.000', seconds: 10800, comment: 'שוטף' }] }, async ctx => {
      const { page, get, hours } = ctx
      await logged(ctx)
      if (gone) await ctx.set({ worklogs: (await get()).worklogs.filter((w: any) => w.id === '7') })
      else await correct(ctx, { comment: 'Workshop' })
      if (!gone) {
        await answer(page, true, false)
        await press(page, 'Delete')
        await expect(says(page)).toContainText('Nothing was deleted.')
        expect((await asked(page))[1]).toBe('Jira has other times or another comment for this report (DEMO-7).\nDelete the report in HRS only, and leave Jira as it is?')
        expect((await hours())[day]).toHaveLength(1)
      }
      await answer(page)
      await press(page, 'Delete')
      await expect(says(page)).toContainText('Deleted from HRS and the team data')
      expect(await asked(page)).toHaveLength(gone ? 1 : 2)
      expect((await hours())[day]).toEqual([])
      expect(await links(page)).toEqual([])
      expect((await get()).jira.map((call: any) => call.kind)).toEqual(['add'])
    })
  })

  test('a worklog that Jira does not let go is left there after a yes, and the day is free again', async () => run({ shared: [{}], held: { [day]: [row(102, '14:00', '17:00', 'Triage')] } }, async ctx => {
    const { page, get, set, hours } = ctx
    await logged(ctx)
    await set({ jiraRefuse: { delete: 'JIRA 403: You do not have the permission to delete this worklog' } })
    await answer(page)
    await press(page, 'Delete', (await hours())[day].findIndex(r => r.startsWith('101')))
    await expect(says(page)).toContainText('Deleted in HRS')
    await press(page, 'Delete')
    await expect(says(page)).toContainText('Nothing more was deleted')
    expect((await hours())[day]).toEqual(['102 14:00 17:00 Triage'])
    await dialog(page).press('Escape')
    await tab(page, 'Settings').click()
    const waits = dayName(day, dayjs().format('YYYY-MM-DD')) + ', Deletion not confirmed', matters = page.getByRole('region', { name: 'What needs you', exact: true })
    await button(page, 'Check: ' + waits).click()
    await expect(matters.getByRole('alert')).toHaveText('Deleted in HRS, but not in Jira yet. This Jira account may not change it. Leave Jira as it is')
    await button(page, 'Leave Jira as it is: ' + waits).click()
    await expect(matters.getByRole('alert')).toHaveText('A worklog on DEMO-7 may still be in Jira. Look there yourself.')
    await expect(matters).toContainText('Deleted in HRS')
    expect((await get()).worklogs).toHaveLength(1)
    expect(await links(page)).toEqual([])
    await tab(page, 'Log').click()
    await button(page, 'Edit reports').click()
    await press(page, 'Delete')
    await expect(says(page)).toHaveText('Deleted from HRS and the team data, and from Jira where it was linked.')
    expect((await hours())[day]).toEqual([])
  }))

  test('what waits for Jira waits for the one who noted it, through every sign-in and restart, and for nobody else', async () => {
    await run({ user: 'dana.example', ...inJira }, async ({ app, page, get, set, hours }) => {
      // Without the team data what waits belongs to the sign-in at HRS, and every sign-in has a key of its own.
      await app.evaluate(({ ipcMain }) => {
        const mock = (name: string, f: () => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, f) }
        mock('supabase:getStatus', () => ({ configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: null, profile: null }))
        mock('hrs:getSessionUser', () => (globalThis as any).fixture.mark)
      })
      await linkAll(page)
      const signIn = async (session: string, mark: string) => {
        await set({ session, mark })
        await page.reload()
        await page.evaluate(() => window.hrs.setTrayPinned(true))
        await answer(page)
      }
      await signIn('e2e', 'dana')
      await set({ jiraRefuse: { update: 'JIRA 503: away', delete: 'JIRA 503: away' } })
      await lastMonth(page)
      await pickDay(page, day)
      await button(page, 'Edit reports').click()
      await press(page, 'Edit')
      await dialog(page).getByLabel('End', { exact: true }).fill('13:00')
      await press(page, 'Save')
      await expect(says(page)).toContainText('Not in Jira DEMO-7 yet.')
      await press(page, 'Delete', 1)
      await expect(says(page)).toContainText('Deleted in HRS, but not in Jira yet.')
      expect((await hours())[day]).toEqual(['101 09:00 13:00 שוטף'])

      const name = dayName(day, dayjs().format('YYYY-MM-DD'))
      const edit = button(page, `Send again: ${name}, DEMO-7 not changed in Jira yet`), deletion = button(page, `Check: ${name}, Deletion not confirmed`)
      const waits = async (there: number) => {
        await tab(page, 'Settings').click()
        await expect(page.getByRole('button', { name: /^Jira / })).toContainText(there ? 'me@example.invalid' : 'Sprint board')
        for (const row of [edit, deletion]) await expect(row).toHaveCount(there)
      }
      await dialog(page).press('Escape')
      await waits(1)
      // The next morning HRS does not say who it is, but the app signed in the same saved user.
      await signIn('second', '')
      await waits(1)
      await signIn('third', 'noam')
      await waits(0)
      await signIn('fourth', 'dana')
      await waits(1)
      await set({ jiraRefuse: {} })
      await edit.click()
      await expect(page.getByText('Sent', { exact: true })).toBeVisible()
      await deletion.click()
      await expect(page.getByText('Checked', { exact: true })).toBeVisible()
      const { jira, worklogs } = await get()
      expect(jira.map((call: any) => call.kind)).toEqual(['update', 'delete', 'update', 'delete'])
      expect(worklogs.map((w: any) => [w.id, w.seconds])).toEqual([['7', 14400]])
      expect((await hours())[day]).toEqual(['101 09:00 13:00 שוטף'])
    })
  })

  test('what waits says whether Jira is not connected, ended the sign-in, or has another account now', async () => run({ shared: [{}], ...inJira }, async ({ app, page, get, set, hours }) => {
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('jira:getStatus')
      ipcMain.handle('jira:getStatus', () => ({ baseUrl: 'https://jira.example.invalid', ...(globalThis as any).fixture.jiraNow }))
    })
    const connected = { configured: true, hasCredentials: true, email: 'me@example.invalid' }
    await set({ jiraNow: connected, jiraRefuse: { add: 'JIRA 503: away', delete: 'JIRA 503: away' } })
    await linkAll(page)
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await answer(page)
    await lastMonth(page)
    await pickDay(page, day)
    await button(page, 'Edit reports').click()
    await press(page, 'Delete', 1)
    await expect(says(page)).toContainText('Deleted in HRS, but not in Jira yet.')
    await dialog(page).press('Escape')
    await preview(page, 'Acme Launch page 16-17, שוטף')
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect(smart(page)).toContainText('Not in Jira DEMO-7 yet.')
    await button(page, 'Close Smart Log').click()
    const before = (await get()).jira.length
    await tab(page, 'Settings').click()
    const rows = page.getByRole('region', { name: 'What needs you', exact: true }).locator('.tu-inside', { has: page.getByRole('alert') })
    for (const [jiraNow, why] of [
      [{ configured: false, hasCredentials: false, email: null }, 'Connect Jira first.'],
      [{ configured: false, hasCredentials: true, email: 'me@example.invalid' }, 'Jira ended the sign-in. Create a new token and connect again.'],
      [{ configured: false, hasCredentials: true, email: 'other@example.invalid' }, 'This change belongs to another Jira account. Connect that one first.'],
      [{ configured: true, hasCredentials: true, email: 'other@example.invalid' }, 'This change belongs to another Jira account. Connect that one first.']
    ] as const) {
      await set({ jiraNow })
      await page.getByRole('button', { name: /^Send again: .*DEMO-7 not changed in Jira yet$/ }).click()
      await expect(rows.filter({ hasText: /^(?!Deleted)/ })).toContainText(why)
      await page.getByRole('button', { name: /^Check: .*Deletion not confirmed$/ }).click()
      await expect(rows.filter({ hasText: /^Deleted/ })).toContainText('Deleted in HRS, but not in Jira yet. ' + why)
    }
    expect((await get()).jira).toHaveLength(before)
    // Nothing is lost: with the right account both are sent.
    await set({ jiraNow: connected, jiraRefuse: {} })
    await page.getByRole('button', { name: /^Send again: .*DEMO-7 not changed in Jira yet$/ }).click()
    await expect(page.getByText('Sent', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /^Check: .*Deletion not confirmed$/ }).click()
    await expect(page.getByText('Checked', { exact: true })).toBeVisible()
    expect((await get()).worklogs.map((w: any) => [w.issueKey, w.started.slice(11, 16)])).toEqual([['DEMO-7', '09:00'], ['DEMO-7', '16:00']])
    expect((await hours())[day]).toEqual(['101 09:00 12:00 שוטף', '101 16:00 17:00 שוטף'])
  }))

  test('an ordinary report is deleted although another report of the day with the same length and comment is in Jira', async () =>
    run({ shared: [{}], mapped: { Northwind: 'DEMO-100' }, held: { [day]: [row(102, '14:00', '17:00', 'שוטף')] } }, async ctx => {
      const { page, get, set, hours } = ctx
      await logged(ctx)
      const { worklogs } = await get()
      await set({ worklogs: [...worklogs, { ...worklogs[0], id: '8', issueKey: 'DEMO-9', started: day + 'T12:00:00.000' }] })
      await answer(page)
      const index = (await hours())[day].findIndex(r => r.startsWith('102'))
      await press(page, 'Delete', index)
      await expect(says(page)).toHaveText('Deleted from HRS and the team data, and from Jira where it was linked. A worklog on DEMO-9 may still be in Jira. Look there yourself.')
      expect((await hours())[day]).toEqual(['101 09:00 12:00 שוטף'])
      expect((await get()).worklogs).toHaveLength(2)
      expect(await links(page)).toHaveLength(2)
    }))
})
