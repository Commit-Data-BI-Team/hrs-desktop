import { expect, test, type Page } from '@playwright/test'
import { jiraSideOf, jiraWaits, withJiraLoggedEntryAliases, worklogNow, type Said, type Worklog } from '../../src/jiraLinks'
import { niceDate } from '../../src/niceDates'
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
  await expect(side(nine, { links, changing: ['1'], logs: [log('1', nine)] })).rejects.toThrow(jiraWaits())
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
  /** How many changes this computer still keeps for Jira. */
  const waiting = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(key => /^hrs\.(?:jira-edit|personal-delete)\.v1:/.test(key)).length)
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
    await expect(says(page)).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked.')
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
      await expect(says(page)).toContainText('Deleted from HRS and Supabase')
      expect(await asked(page)).toHaveLength(gone ? 1 : 2)
      expect((await hours())[day]).toEqual([])
      expect(await links(page)).toEqual([])
      expect((await get()).jira.map((call: any) => call.kind)).toEqual(['add'])
    })
  })

  test('a worklog that Jira does not let go stays there by itself, and the day is free', async () => run({ shared: [{}], held: { [day]: [row(102, '14:00', '17:00', 'Triage')] } }, async ctx => {
    const { page, get, set, hours } = ctx
    await logged(ctx)
    await set({ jiraRefuse: { delete: 'JIRA 403: You do not have the permission to delete this worklog' } })
    await answer(page)
    await press(page, 'Delete', (await hours())[day].findIndex(r => r.startsWith('101')))
    await expect(says(page)).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked. A worklog on DEMO-7 may still be in Jira. Look there yourself.')
    expect((await hours())[day]).toEqual(['102 14:00 17:00 Triage'])
    expect((await get()).worklogs).toHaveLength(1)
    expect(await links(page)).toEqual([])
    expect(await waiting(page)).toBe(0)
    await press(page, 'Delete')
    await expect(says(page)).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked.')
    expect((await hours())[day]).toEqual([])
  }))

  test('what waits for Jira waits for the one who noted it, through every sign-in and restart, and for nobody else', async () => {
    await run({ user: 'dana.example', ...inJira }, async ({ app, page, get, set, hours }) => {
      // Without Supabase what waits belongs to the sign-in at HRS, and every sign-in has a key of its own.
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
      await expect(says(page)).toHaveText('Saved in HRS. Jira gets it later. Supabase gets it once it is connected in Settings.')
      await press(page, 'Delete', 1)
      await expect(says(page)).toHaveText('Deleted in HRS. Jira gets it later.')
      expect((await hours())[day]).toEqual(['101 09:00 13:00 שוטף'])

      // Every start tries once what belongs to whoever is signed in. Nobody is asked to do anything.
      const tries = async () => (await get()).jira.length
      const starts = async (session: string, mark: string, mine: boolean) => {
        const before = await tries()
        await signIn(session, mark)
        if (mine) await expect.poll(tries, { timeout: 20_000 }).toBeGreaterThan(before)
        else {
          await page.waitForTimeout(2500)
          expect(await tries()).toBe(before)
        }
        expect(await waiting(page)).toBe(2)
      }
      // The next morning HRS does not say who it is, but the app signed in the same saved user.
      await starts('second', '', true)
      await starts('third', 'noam', false)
      await set({ jiraRefuse: {} })
      await starts('fourth', 'noam', false)
      await signIn('fifth', 'dana')
      await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
      const { jira, worklogs } = await get()
      expect(jira.slice(-2).map((call: any) => call.kind).sort()).toEqual(['delete', 'update'])
      expect(worklogs.map((w: any) => [w.id, w.seconds])).toEqual([['7', 14400]])
      expect((await hours())[day]).toEqual(['101 09:00 13:00 שוטף'])
    })
  })

  test('what waits goes only to the Jira account it was noted with, and is never lost', async () => run({ shared: [{}], ...inJira }, async ({ app, page, get, set, hours }) => {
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
    await expect(says(page)).toHaveText('Deleted in HRS. Jira gets it later.')
    await dialog(page).press('Escape')
    await preview(page, 'Acme Launch page 16-17, שוטף')
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect(smart(page)).toContainText('Saved in HRS. Jira gets it later.')
    await button(page, 'Close Smart Log').click()
    const before = (await get()).jira.length
    for (const jiraNow of [
      { configured: false, hasCredentials: false, email: null },
      { configured: false, hasCredentials: true, email: 'me@example.invalid' },
      { configured: false, hasCredentials: true, email: 'other@example.invalid' },
      { configured: true, hasCredentials: true, email: 'other@example.invalid' }
    ]) {
      await set({ jiraNow, jiraRefuse: {} })
      await page.reload()
      await expect(tab(page, 'Log')).toBeVisible()
      await page.waitForTimeout(2000)
      expect([(await get()).jira.length, await waiting(page)]).toEqual([before, 2])
    }
    // With the right account both are sent, without a press.
    await set({ jiraNow: connected })
    await page.reload()
    await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
    expect((await get()).worklogs.map((w: any) => [w.issueKey, w.started.slice(11, 16)])).toEqual([['DEMO-7', '09:00'], ['DEMO-7', '16:00']])
    expect((await hours())[day]).toEqual(['101 09:00 12:00 שוטף', '101 16:00 17:00 שוטף'])
  }))

  /** An edit and a deletion of one day that Jira did not take, because it was away. */
  async function twoWait(page: Page, set: Ctx['set']) {
    await linkAll(page)
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await answer(page)
    await set({ jiraRefuse: { update: 'JIRA 503: away', delete: 'JIRA 503: away' } })
    await lastMonth(page)
    await pickDay(page, day)
    await button(page, 'Edit reports').click()
    await press(page, 'Delete', 1)
    await expect(says(page)).toHaveText('Deleted in HRS. Jira gets it later.')
    await press(page, 'Edit')
    await dialog(page).getByLabel('End', { exact: true }).fill('13:00')
    await press(page, 'Save')
    await expect(says(page)).toHaveText('Saved in HRS. Jira gets it later.')
    expect(await waiting(page)).toBe(2)
  }

  test('what Jira refuses only later is said on Log, and nothing waits for it any more', async () => run({ ...inJira }, async ({ page, get, set }) => {
    await twoWait(page, set)
    await set({ jiraRefuse: { update: 'JIRA 403: no', delete: 'JIRA 403: no' } })
    await page.reload()
    await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
    const told = page.locator('.log-messages')
    await expect(told).toContainText(`Jira DEMO-7 stays as it is for ${niceDate(day)}. This Jira account may not change it.`)
    await expect(told).toContainText(`${niceDate(day)}: Deleted. A worklog on DEMO-8 may still be in Jira. Look there yourself.`)
    expect((await get()).worklogs.map((w: any) => [w.id, w.seconds])).toEqual([['7', 10800], ['8', 3600]])
  }))

  test('what Jira refused stays on Log while Smart Log is open and work is logged, and goes when it was seen', async () => run({ ...inJira }, async ({ page, set, hours }) => {
    const told = page.locator('.log-messages'), stays = `Jira DEMO-7 stays as it is for ${niceDate(day)}. This Jira account may not change it.`
    await twoWait(page, set)
    await set({ jiraRefuse: { update: 'JIRA 403: no', delete: 'JIRA 403: no' } })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
    await lastMonth(page)
    await preview(page, `Acme Design sync 16-17 ${day}, planned the week`)
    await expect(told).toContainText(stays)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect.poll(async () => (await hours())[day]).toContain('101 16:00 17:00 planned the week')
    await expect(smart(page)).toContainText('Report saved')
    // One note for all of it, and not one on top of the other.
    await expect(told.locator('.tu-note')).toHaveCount(1)
    await expect(told).toContainText(stays)
    await told.getByRole('button', { name: 'OK', exact: true }).click()
    await expect(told).toHaveCount(0)
    await button(page, 'Close Smart Log').click()
    await expect(told).toHaveCount(0)
    expect(await waiting(page)).toBe(0)
  }))

  test('what Jira refused of a day stands in the dialog of that day, and closing it is enough', async () => run({ ...inJira }, async ({ page, set }) => {
    await twoWait(page, set)
    await set({ jiraRefuse: { update: 'JIRA 403: no', delete: 'JIRA 403: no' } })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    const told = page.locator('.log-messages'), stays = `Jira DEMO-7 stays as it is for ${niceDate(day)}. This Jira account may not change it.`
    await expect(told).toContainText(stays, { timeout: 20_000 })
    await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
    await lastMonth(page)
    await pickDay(page, day)
    await button(page, 'Edit reports').click()
    await expect(dialog(page).getByRole('alert')).toContainText(stays)
    await expect(dialog(page).getByRole('alert')).toHaveCount(1)
    await dialog(page).press('Escape')
    await expect(told).toHaveCount(0)
  }))

  test('while Jira lets the account in nowhere, its refusals give nothing up', async () => run({ ...inJira }, async ({ app, page, get, set }) => {
    await twoWait(page, set)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('jira:getStatus')
      ipcMain.handle('jira:getStatus', () => ({ configured: true, hasCredentials: true, baseUrl: 'https://jira.example.invalid', email: 'me@example.invalid', problem: (globalThis as any).fixture.problem }))
    })
    for (const problem of ['JIRA 404: <title>Page unavailable</title>', 'JIRA 403: {"errorMessages":["No access"]}']) {
      await set({ problem, jiraRefuse: { update: problem, delete: problem } })
      await page.reload()
      await expect(tab(page, 'Log')).toBeVisible()
      await page.waitForTimeout(3000)
      expect(await waiting(page), problem).toBe(2)
    }
    await set({ problem: null, jiraRefuse: {} })
    await page.reload()
    await expect.poll(() => waiting(page), { timeout: 20_000 }).toBe(0)
    expect((await get()).worklogs.map((w: any) => [w.id, w.seconds])).toEqual([['7', 14400]])
  }))

  test('what waits for a Jira account that is not connected any more locks no report and no day', async () => run({ ...inJira }, async ({ app, page, get, set, hours }) => {
    await twoWait(page, set)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('jira:getStatus')
      ipcMain.handle('jira:getStatus', () => ({ configured: true, hasCredentials: true, baseUrl: 'https://jira.example.invalid', email: 'other@example.invalid' }))
    })
    await set({ jiraRefuse: {} })
    await page.reload()
    await page.evaluate(() => window.hrs.setTrayPinned(true))
    const before = (await get()).jira.length
    await lastMonth(page)
    await pickDay(page, day)
    await button(page, 'Edit reports').click()
    const edit = async () => {
      await press(page, 'Edit')
      await dialog(page).getByLabel('End', { exact: true }).fill('14:00')
      await press(page, 'Save')
    }
    await answer(page, false)
    await edit()
    await expect(dialog(page).getByRole('alert')).toHaveText('Nothing was saved.')
    expect(await waiting(page)).toBe(2)
    await press(page, 'Cancel')
    await answer(page)
    await edit()
    await expect(says(page)).toHaveText('Report saved.')
    expect(await asked(page)).toEqual(['The last change of this report still waits for a Jira account that is not connected.\nChange HRS only, and leave Jira as it is?'])
    await answer(page)
    await press(page, 'Delete')
    await expect(says(page)).toContainText('A worklog on DEMO-8 may still be in Jira. Look there yourself.')
    expect((await asked(page))[1]).toBe('The last deletion of this day still waits for a Jira account that is not connected.\nLeave Jira as it is?')
    expect((await hours())[day]).toEqual([])
    expect([await waiting(page), (await get()).jira.length]).toEqual([0, before])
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
      await expect(says(page)).toHaveText('Deleted from HRS and Supabase, and from Jira where it was linked. A worklog on DEMO-9 may still be in Jira. Look there yourself.')
      expect((await hours())[day]).toEqual(['101 09:00 12:00 שוטף'])
      expect((await get()).worklogs).toHaveLength(2)
      expect(await links(page)).toHaveLength(2)
    }))
})
