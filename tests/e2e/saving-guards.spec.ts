import { expect, test, type Page } from '@playwright/test'
import { niceDate } from '../../src/niceDates'
import { button, chooseTask, day, days, lastMonth, opener, pickDay, preview, row, run, smart, tab } from './saving-app'

// Hours are never doubled, lost or tied to the wrong task when two things happen at once: a list that waited while its days
// changed, two saves side by side, a night, an ended sign-in, or a Jira that did not answer.
test.setTimeout(150_000)
const note = (page: Page) => page.locator('.sbp-note')
const rows = (page: Page) => page.locator('.sbp-row')
const logRest = (page: Page) => page.getByRole('button', { name: /^Log (work|\d+ reports?)$/ }).last()
const routes = (page: Page) => page.evaluate(() => Object.entries(localStorage)
  .filter(([key]) => key.startsWith('hrs-report-routes:v2:')).flatMap(([, value]) => Object.keys(JSON.parse(value))))
const links = async (page: Page) => Object.keys(await page.evaluate(() => window.hrs.getJiraLoggedEntries())).filter(key => key.startsWith('timed'))
const meeting = (date: string, from: string, to: string, subject: string) => ({
  subject, startTime: `${date} ${from}:00`, endTime: `${date} ${to}:00`, participants: 'Fixture Guest',
  attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null
})
async function logMeeting(page: Page, name: RegExp, project: RegExp, task: RegExp) {
  await page.getByRole('button', { name }).first().click({ timeout: 30_000 })
  const dialog = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  await dialog.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: project }).first().click()
  await dialog.getByRole('textbox', { name: 'Task', exact: true }).click()
  await page.getByRole('option', { name: task }).first().click()
  return dialog
}

test('a waiting Fill list does not add to days that were reported meanwhile', async () => run({ full: true, gaps: days.slice(0, 3) }, async ({ page, web, hours, get }) => {
  await lastMonth(page)
  await button(page, /^Fill /).click()
  await expect(rows(page)).toHaveCount(3)
  await chooseTask(page, 'Design sync')
  await button(page, 'Manual report').click()
  await pickDay(page, days[0])
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Core platform/ }).first().click()
  await page.getByLabel('Start', { exact: true }).fill('09:00')
  await page.getByLabel('End', { exact: true }).fill('18:00')
  await page.getByLabel('Comment', { exact: true }).fill('Worked for the other customer')
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[0]].length).toBe(1)
  await web(days[1], [row(103, '09:00', '18:00', 'Reported on the web')])
  await opener(page).click()
  const sent = (await get()).posts.length
  await button(page, 'Log 3 reports').click()
  await expect(smart(page)).toContainText('changed in HRS after this list was made', { timeout: 20_000 })
  expect((await get()).posts).toHaveLength(sent)
  await logRest(page).click()
  await expect(note(page)).toContainText(/saved/, { timeout: 20_000 })
  const now = await hours()
  for (const date of days.slice(0, 3)) expect(now[date], date).toHaveLength(1)
}))

// HRS gives a month without times and a day with them, and comments may have line breaks, quotes and blanks at their ends.
const part = [row(102, '09:00', '12:00', ' Line one\nline "two" '), row(103, '12:00', '14:30', "it's <b>half</b> & half  "), row(103, '16:00', '17:00', '')]
const short = days.slice(0, 4)
async function fill(page: Page) {
  await lastMonth(page)
  await button(page, /^Fill /).click()
  await expect(rows(page)).toHaveCount(4)
  await chooseTask(page, 'Design sync')
  await expect(button(page, 'Log 4 reports')).toBeEnabled()
}
const whole = async (hours: () => Promise<Record<string, string[]>>) => {
  const now = await hours(), at = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
  return short.map(date => now[date].reduce((sum, text) => { const [, from, to] = text.split(' '); return sum + at(to) - at(from) }, 0) / 60)
}

test('a day that is reported elsewhere while a list is being saved gets nothing on top, and the list says where it stopped', async () => run({ full: true, gaps: short, noTimes: true,
  held: { [days[0]]: part, [days[2]]: part } }, async ({ page, web, set, get, hours }) => {
  await fill(page)
  await set({ pause: 1200 })
  await button(page, 'Log 4 reports').click()
  await expect.poll(async () => (await get()).posts.length).toBe(1)
  // On the website: an hour on a day that had hours, and one on a day that was empty.
  await web(days[2], [...part, row(102, '18:00', '19:00', 'On the website')])
  await web(days[3], [row(102, '18:00', '19:00', 'On the website')])
  // The missing 2:30 lie inside the day, not behind its last report from 17:00 to 19:30.
  await expect(note(page)).toContainText(`Stopped at ${niceDate(days[2])} 13:30: The day changed in HRS after this list was made. This report was not sent. Saved 2 of 4. The later ones were not sent.`, { timeout: 20_000 })
  await expect(rows(page).locator('.sbp-tag')).toHaveText(['saved', 'saved', 'not saved', 'not sent'])
  expect((await get()).posts.map((post: { date: string }) => post.date)).toEqual(days.slice(0, 2))
  expect(await whole(hours)).toEqual([9, 9, 7.5, 1])
  // What changed is not added without a new tick.
  await button(page, 'Continue with 2 left').click()
  await expect(smart(page)).toContainText('0 of 2 selected')
}))

test('a list whose days nobody changed is saved to its end, also when it goes on after a stop', async () => run({ full: true, gaps: short, noTimes: true,
  held: { [days[0]]: part, [days[1]]: [...part].reverse(), [days[2]]: part.slice(1), [days[3]]: part, [days[4]]: [row(103, '08:00', '17:00', 'A whole\nday ')] }, mode: { [days[1]]: 'refuse' },
  meetings: [meeting(days[4], '17:00', '18:15', 'Weekly status'), meeting(days[4], '18:15', '19:30', 'Planning')] }, async ({ page, set, get, hours }) => {
  await fill(page)
  await button(page, 'Log 4 reports').click()
  await expect(note(page)).toContainText('Stopped at ' + niceDate(days[1]), { timeout: 20_000 })
  await set({ mode: { [days[2]]: 'refuse' } })
  await button(page, 'Continue with 3 left').click()
  await button(page, 'Log 3 reports').click()
  await expect(note(page)).toContainText('Stopped at ' + niceDate(days[2]), { timeout: 20_000 })
  await set({ mode: { [days[3]]: 'refuse' } })
  await button(page, 'Continue with 2 left').click()
  await button(page, 'Log 2 reports').click()
  await expect(note(page)).toContainText('Stopped at ' + niceDate(days[3]), { timeout: 20_000 })
  await set({ mode: {} })
  await button(page, 'Continue with 1 left').click()
  await logRest(page).click()
  await expect(note(page)).toContainText('1 report saved.', { timeout: 20_000 })
  expect(await whole(hours)).toEqual([9, 9, 9, 9])
  expect((await get()).posts).toHaveLength(7)
  // Two of a list on one day: the first is no change of the day for the second.
  await button(page, 'Close Smart Log').click()
  await button(page, 'Sync Meetings').click()
  await button(page, '2 to report').click()
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(2)
  await chooseTask(page, 'Design sync')
  await button(page, 'Log 2 reports').click()
  await expect(note(page)).toContainText('All 2 reports saved.', { timeout: 20_000 })
  expect((await hours())[days[4]]).toHaveLength(3)
}))

test('a waiting list of meetings leaves out the one that was logged by itself', async () => run({ meetings: [
  meeting(days[0], '10:00', '11:00', 'Weekly status'), meeting(days[1], '12:00', '13:00', 'Design review'), meeting(days[2], '15:00', '16:00', 'Planning')
] }, async ({ page, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '3 to report').click()
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(3)
  await chooseTask(page, 'Design sync')
  await button(page, 'Manual report').click()
  await button(page, 'Manual report').click()
  if (!(await page.getByRole('region', { name: 'Meetings to report', exact: true }).isVisible())) await button(page, '3 to report').click()
  const dialog = await logMeeting(page, /^Log Design review/, /Core platform/, /Triage/)
  await dialog.getByRole('button', { name: 'Log meeting', exact: true }).click()
  await expect(dialog).toHaveCount(0, { timeout: 20_000 })
  await opener(page).click()
  await button(page, 'Log 3 reports').click()
  await expect(smart(page)).toContainText('changed in HRS after this list was made', { timeout: 20_000 })
  await button(page, 'Log 2 reports').click()
  await expect(note(page)).toContainText(/saved/, { timeout: 20_000 })
  const now = await hours()
  for (const date of days.slice(0, 3)) expect(now[date], date).toHaveLength(1)
}))

test('a meeting that HRS already holds is not logged a second time', async () => run({ meetings: [meeting(days[0], '10:00', '11:00', 'Weekly status')] }, async ({ page, web, hours }) => {
  await lastMonth(page)
  await page.waitForTimeout(1500)
  await web(days[0], [row(103, '10:00', '11:00', 'Weekly status')])
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  await button(page, 'Report all').click()
  await expect(rows(page)).toHaveCount(1)
  await chooseTask(page, 'Design sync')
  await expect(smart(page).getByRole('button', { name: /^Log (work|\d+ reports?)$/ })).toBeDisabled()
  expect((await hours())[days[0]]).toHaveLength(1)
}))

test('last month is read again when it is shown, and stays on the screen while HRS does not answer', async () => run({ shared: [{}], held: { [days[0]]: [row(101, '09:00', '18:00', 'Slides')] } }, async ({ page, app, web, set }) => {
  const line = page.locator('.quick-report-day'), projects = page.locator('.quick-project-cap').first()
  const phone = (date: string) => web(date, [row(102, '09:00', '18:00', 'From the phone')])
  await lastMonth(page)
  await pickDay(page, days[0])
  await expect(line).toContainText('1 report')
  await expect(projects).toBeVisible()

  // The phone fills a day while another month is on the screen. What is known is not taken away while it is read again.
  await button(page, 'Next month').click()
  await phone(days[1])
  await set({ monthPause: 500 })
  await page.evaluate(() => {
    const said = ((window as any).said = [] as string[])
    new MutationObserver(() => said.push(document.querySelector('.quick-report-day')?.textContent ?? '')).observe(document.body, { childList: true, subtree: true, characterData: true })
  })
  await lastMonth(page)
  await pickDay(page, days[1])
  await expect(line).toContainText('1 report')
  expect((await page.evaluate(() => (window as any).said as string[])).filter(text => text.includes('Loading'))).toEqual([])

  // The tray is opened again with last month on it.
  await phone(days[2])
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.webContents.send('app:trayOpened')))
  await pickDay(page, days[2])
  await expect(line).toContainText('1 report')

  // HRS does not answer: the old numbers stay and say so. A preview does not count with them, it asks for its day.
  await set({ monthPause: 0, monthFails: true })
  await phone(days[3])
  await button(page, 'Next month').click()
  await lastMonth(page)
  await pickDay(page, days[2])
  await expect(line).toContainText('1 report · not up to date')
  await expect(page.getByRole('region', { name: 'Missing this month', exact: true })).toContainText('Not up to date')
  await expect(projects).toBeVisible()
  await pickDay(page, days[3])
  await preview(page, 'Northwind 18-19 mail')
  await expect(smart(page)).toContainText(`${niceDate(days[3])} will have 10:00 of 9:00`)
}))

test('a meeting logged beside a running list keeps every shared task and Jira link', async () => run({ shared: [{}], meetings: [meeting(days[0], '14:00', '15:00', 'Weekly status')] }, async ({ page, set, get, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await expect(button(page, '1 to report')).toBeVisible()
  await preview(page, `Acme Launch page 9-12 from ${days[0]} to ${days[4]}`)
  await expect(rows(page).first()).toContainText('Launch page')
  await set({ pause: 1500, dayPause: 900 })
  await button(page, 'Log 5 reports').click()
  await expect.poll(async () => (await get()).posts.length).toBe(1)
  await button(page, 'Close Smart Log').click()
  await button(page, '1 to report').click()
  const dialog = await logMeeting(page, /^Log Weekly status/, /Website revamp/, /Launch page/), save = dialog.getByRole('button', { name: 'Log meeting', exact: true })
  // Pressed again and again, as an impatient person does: it waits for its turn.
  await expect(async () => {
    if (await dialog.count() && await save.isEnabled()) await save.click({ timeout: 1000 })
    await expect(dialog).toHaveCount(0, { timeout: 500 })
  }).toPass({ timeout: 60_000 })
  await expect(opener(page)).toContainText(/saved/, { timeout: 60_000 })
  await expect.poll(async () => (await routes(page)).length).toBe(6)
  expect(await links(page)).toHaveLength(6)
  const known = await routes(page), now = await hours()
  expect(days.filter(date => !known.some(key => key.startsWith(date + '|') && key.includes('09:00')))).toEqual([])
  expect(days.map(date => now[date].length)).toEqual([2, 1, 1, 1, 1])
}))

test('Delete beside a running list is refused with a sentence and works a moment later', async () => run({ shared: [{}], held: { [days[4]]: [row(102, '09:00', '10:00', 'To be deleted')] } }, async ({ page, get, set, hours }) => {
  await lastMonth(page)
  await preview(page, `Acme Launch page 13-15 from ${days[0]} to ${days[3]}`)
  await expect(rows(page)).toHaveCount(4)
  await set({ pause: 1500, dayPause: 900 })
  await button(page, 'Log 4 reports').click()
  await expect.poll(async () => (await get()).posts.length, { timeout: 20_000 }).toBe(1)
  await button(page, 'Close Smart Log').click()
  const dialog = page.getByRole('dialog'), remove = dialog.getByRole('button', { name: 'Delete', exact: true })
  await expect(async () => {
    await day(page, days[4]).click({ button: 'right', timeout: 1000 })
    await expect(dialog).toBeVisible({ timeout: 300 })
  }).toPass({ timeout: 20_000 })
  await expect(async () => {
    if (await remove.count() && await remove.isEnabled()) await remove.click({ timeout: 1000 })
    expect((await hours())[days[4]]).toHaveLength(0)
  }).toPass({ timeout: 60_000 })
  await expect(dialog).toContainText('Deleted from HRS', { timeout: 20_000 })
  await page.keyboard.press('Escape')
  await set({ pause: 0, dayPause: 0 })
  await expect(opener(page)).toContainText('saved', { timeout: 60_000 })
  const now = await hours(), known = await routes(page)
  expect(days.slice(0, 4).filter(date => !known.some(key => key.startsWith(date + '|')))).toEqual([])
  expect(days.map(date => now[date].length)).toEqual([1, 1, 1, 1, 0])
}))

test('an account that HRS does not name is asked about once, and Settings keeps the question until it is answered', async () => run({}, async ({ app, page, get }) => {
  await app.evaluate(({ ipcMain }) => {
    let same = false
    ipcMain.removeHandler('supabase:prepareReportSync')
    ipcMain.handle('supabase:prepareReportSync', (_event, asked) => {
      if (!same && !asked.confirmAccount) throw Error('Confirm the current HRS account in Settings before syncing.')
      same = true
      return 'snapshot'
    })
  })
  await page.reload()
  await page.evaluate(() => {
    const asked: string[] = []
    Object.assign(window, { asked, confirm: (text: string) => { asked.push(text); return false } })
    return window.hrs.setTrayPinned(true)
  })
  await lastMonth(page)
  const sent = async () => [...new Set((await get()).sync.flatMap((s: any) => s.rows.map((r: any) => r.date)))].filter(date => days.includes(date as string)).sort()
  for (const date of days.slice(0, 2)) {
    await preview(page, `Acme 9-12 ${date}, prepared the plan`)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect(smart(page)).toContainText('Saved in HRS. Supabase gets it once you confirm your account in Settings.', { timeout: 20_000 })
  }
  expect(await page.evaluate(() => (window as any).asked)).toEqual([expect.stringContaining('Is your HRS account the one of test@example.invalid, employee 44?')])
  expect(await sent()).toEqual([])
  await tab(page, 'Settings').click()
  await expect(page.locator("[data-row='team']")).toContainText('Is this your account?')
  await button(page, 'Yes, it is mine: Supabase').click()
  await expect.poll(sent, { timeout: 20_000 }).toEqual(days.slice(0, 2))
  await expect(page.locator("[data-row='team']")).not.toContainText('Is this your account?')
  expect((await get()).posts).toHaveLength(2)
}))

/** The changes that wait for Jira on this computer. */
const edits = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.jira-edit.v1:')).length)

test('a day that waits for Supabase and cannot be noted is named on Log until it is safe', async () => run({ sbFail: [days[0]] }, async ({ app, page, set }) => {
  await app.evaluate(({ ipcMain }) => {
    const name = 'app:setPendingReportSyncMonths', real = (ipcMain as any)._invokeHandlers.get(name)
    ipcMain.removeHandler(name)
    ipcMain.handle(name, (...a) => { if ((globalThis as any).fixture.fileBusy) throw Error('EBUSY: resource busy or locked'); return real(...a) })
  })
  await set({ fileBusy: true })
  const keep = `Keep HRS Desktop open until Supabase has the hours of ${niceDate(days[0])}.`, told = page.locator('.log-messages')
  await lastMonth(page)
  await preview(page, `Acme Design sync 9-12 ${days[0]}, planned the week`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Saved in HRS. Supabase gets it later.', { timeout: 20_000 })
  // Smart Log is open, and another save does not take it away. Nobody has to press anything.
  await expect(told).toHaveText(keep)
  await preview(page, `Acme Design sync 9-12 ${days[1]}, planned the week`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Report saved', { timeout: 20_000 })
  await expect(told).toHaveText(keep)
  await expect(told.getByRole('button')).toHaveCount(0)
  await button(page, 'Close Smart Log').click()
  await pickDay(page, days[0])
  await button(page, 'Edit reports').click()
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveText(keep)
  // The file is free again, and Supabase is still away.
  await set({ fileBusy: false })
  await expect(page.getByText(keep)).toHaveCount(0, { timeout: 70_000 })
  expect(await page.evaluate(() => window.hrs.getPendingReportSyncMonths())).toEqual(['fixture-id|44|' + days[0]])
}))

test('a copy that was running already does not take away the note of a newer save', async () => run({ sbFail: [days[0]] }, async ({ app, page, get, set, hours }) => {
  // started: how many copies of this day reached Supabase, let: how many of them get an answer.
  await app.evaluate(({ ipcMain }, date) => {
    const x = Object.assign((globalThis as any).fixture, { started: 0, let: 99 }), name = 'supabase:syncWorkReports', real = (ipcMain as any)._invokeHandlers.get(name)
    ipcMain.removeHandler(name)
    ipcMain.handle(name, async (event, sent) => {
      const turn = sent.startDate === date ? ++x.started : 0
      while (turn > x.let) await new Promise(done => setTimeout(done, 50))
      return real(event, sent)
    })
  }, days[0])
  const save = async (time: string) => {
    await lastMonth(page)
    await preview(page, `Acme Design sync ${time} ${days[0]}, planned the week`)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  }
  const noted = () => page.evaluate(() => window.hrs.getPendingReportSyncMonths()), key = 'fixture-id|44|' + days[0]
  await save('9-12')
  await expect(smart(page)).toContainText('Saved in HRS. Supabase gets it later.', { timeout: 20_000 })
  await expect.poll(noted).toEqual([key])
  // The next start copies the day. Before it is done, one more report is saved.
  await set({ sbFail: [], started: 0, let: 0 })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect.poll(async () => (await get()).started, { timeout: 20_000 }).toBe(1)
  await save('13-15')
  await expect.poll(async () => (await hours())[days[0]], { timeout: 20_000 }).toHaveLength(2)
  await set({ let: 1 })
  await expect.poll(async () => (await get()).started, { timeout: 20_000 }).toBe(2)
  expect(await noted()).toEqual([key])
  await set({ let: 99 })
  await expect.poll(noted, { timeout: 20_000 }).toEqual([])
  expect((await get()).sync.at(-1).rows.map((row: any) => row.from)).toEqual(['09:00', '13:00'])
}))

test('a worklog that did not reach Jira with a new report is sent once by the next start', async () => run({ shared: [{}], jiraFail: [days[0]] }, async ({ page, get, set }) => {
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[0]}, prepared the page`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Saved in HRS. Jira gets it later.', { timeout: 20_000 })
  await set({ jiraFail: [] })
  await page.reload()
  await expect.poll(() => edits(page), { timeout: 20_000 }).toBe(0)
  const now = await get()
  expect(now.worklogs).toHaveLength(1)
  expect(now.posts).toHaveLength(1)
}))

test('the worklog of a meeting waits as well, and one that did arrive is not added twice', async () => run({ shared: [{}], jiraFail: [days[0]],
  meetings: [meeting(days[0], '14:00', '15:00', 'Weekly status')] }, async ({ page, get, set }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  const dialog = await logMeeting(page, /^Log Weekly status/, /Website revamp/, /Launch page/)
  await dialog.getByRole('button', { name: 'Log meeting', exact: true }).click()
  await expect(page.locator('.log-messages')).toHaveText('Meeting logged. Jira gets it later.')
  const [{ kind, ...sent }] = (await get()).jira
  expect([kind, sent.issueKey, sent.seconds, sent.comment, sent.started.slice(0, 16)]).toEqual(['add', 'DEMO-7', 3600, 'Weekly status', days[0] + 'T14:00'])
  // Only the answer of Jira was lost.
  await set({ jiraFail: [], worklogs: [{ id: '77', authorId: 'me', ...sent }] })
  await page.reload()
  await expect.poll(() => edits(page), { timeout: 20_000 }).toBe(0)
  const now = await get()
  expect([now.jira.length, now.worklogs.length, now.posts.length]).toEqual([1, 1, 1])
  expect(await links(page)).toHaveLength(1)
}))

test('a meeting whose save got no answer is looked up by itself and is not sent twice', async () => run({ mode: { [days[0]]: 'unclear' },
  meetings: [meeting(days[0], '14:00', '15:00', 'Weekly status')] }, async ({ page, get, set, hours }) => {
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  const dialog = await logMeeting(page, /^Log Weekly status/, /Website revamp/, /Design sync/), save = dialog.getByRole('button', { name: 'Log meeting', exact: true })
  await save.click()
  await expect(dialog.getByRole('alert')).toHaveText('HRS saved this report. Do not log it again.')
  await set({ mode: {} })
  await save.click()
  await expect(dialog.getByRole('alert')).toContainText('HRS already has a report of this meeting')
  expect((await get()).posts).toHaveLength(1)
  expect((await hours())[days[0]]).toHaveLength(1)
}))

test('a report that was written by hand is settled by itself as well', async () => run({ mode: { [days[2]]: 'lost' } }, async ({ page, set, hours }) => {
  await lastMonth(page)
  await button(page, 'Manual report').click()
  await pickDay(page, days[2])
  await page.getByRole('textbox', { name: 'Project', exact: true }).click()
  await page.getByRole('option', { name: /Core platform/ }).first().click()
  await page.getByLabel('Start', { exact: true }).fill('09:00')
  await page.getByLabel('End', { exact: true }).fill('10:00')
  await page.getByLabel('Comment', { exact: true }).fill('Prepared the plan')
  await button(page, 'Log work').click()
  await expect(page.getByText('HRS did not save this report. You can log it now.')).toBeVisible()
  await expect(page.getByText(/^HRS did not answer/)).toHaveCount(0)
  await set({ mode: {} })
  await button(page, 'Log work').click()
  await expect.poll(async () => (await hours())[days[2]]).toEqual(['102 09:00 10:00 Prepared the plan'])
}))

test('the next morning a report without a date belongs to the new day', async () => run({}, async ({ page, app, get }) => {
  await page.clock.install({ time: new Date('2026-12-23T17:30:00') })
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect(page.locator('.tray-day-button').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.tray-content')).toContainText('Wed 23 Dec')
  await page.clock.setSystemTime(new Date('2026-12-24T09:05:00'))
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('tray:opened') })
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
  await expect(page.locator('.tray-content')).toContainText('Thu 24 Dec')
  await preview(page, 'Acme 17-18, prepared the plan')
  await smart(page).getByRole('button', { name: /^Log work/ }).click()
  await page.clock.runFor(4000)
  await expect.poll(async () => (await get()).posts.map((p: { date: string }) => p.date)).toEqual(['2026-12-24'])
}))

test('whatever fails after HRS saved is no reason to log the hours again', async () => run({ slackOn: true, slackFail: true }, async ({ page, get, hours }) => {
  const saved = 'Saved in HRS. The steps after that did not finish.'
  // A step after the save stops in a way that nobody planned for.
  const stop = () => page.evaluate(() => { crypto.randomUUID = () => { throw Error('Fixture stopped') } })
  await lastMonth(page)
  await pickDay(page, days[1])
  await preview(page, 'Acme 9-12, prepared the plan')
  const log = smart(page).getByRole('button', { name: 'Log work', exact: true })
  await expect(log).toBeEnabled()
  await stop()
  await log.click()
  await expect(smart(page)).toContainText('Report saved.The steps after that did not finish.', { timeout: 20_000 })
  await expect(log).toHaveCount(0) // the draft is gone, so nothing can be sent twice
  await button(page, 'Close Smart Log').click()

  await button(page, 'Manual report').click()
  await page.getByRole('group', { name: 'Recent tasks' }).getByRole('button', { name: /Design sync/ }).first().click()
  await page.getByLabel('Start', { exact: true }).fill('13:00')
  await page.getByLabel('End', { exact: true }).fill('14:00')
  await page.getByLabel('Comment', { exact: true }).fill('Second part')
  await button(page, 'Log work').click()
  await expect(page.locator('.log-messages')).toContainText(saved, { timeout: 20_000 })
  await expect(page.locator('#tray-panel')).not.toContainText(/not saved/i)
  await expect(page.getByLabel('Comment', { exact: true })).toHaveValue('')
  expect((await get()).posts).toHaveLength(2)
  expect((await hours())[days[1]]).toHaveLength(2)
}))

test('an ended sign-in is noticed by Smart Log and by Fill, and the second press works', async () => run({ user: 'dana', renew: 'renewed' }, async ({ page, get, set }) => {
  const signedIn = async () => (await get()).signedIn
  await lastMonth(page)
  await pickDay(page, days[1])
  await preview(page, 'Acme 8:15-9:45, a long comment that took some time to write')
  const save = smart(page).getByRole('button', { name: 'Log work', exact: true })
  await expect(save).toBeEnabled()
  await set({ signedIn: false })
  await save.click()
  await expect.poll(signedIn, { timeout: 15_000 }).toBe(true)
  if (await opener(page).count()) await opener(page).click()
  await expect(save).toBeEnabled({ timeout: 20_000 })
  await save.click()
  await expect(smart(page)).toContainText('Report saved.', { timeout: 20_000 })
  expect((await get()).posts).toHaveLength(1)
  await button(page, 'Close Smart Log').click()
  await expect(button(page, /^Fill /)).toBeVisible({ timeout: 20_000 })
  await set({ signedIn: false, renew: 'renewed-2' })
  await button(page, /^Fill /).click()
  await expect.poll(signedIn, { timeout: 15_000 }).toBe(true)
}))

test('an HRS session that could not be read with the month is read again, and hours can be logged', async () => run({ session: '' }, async ({ page, get, set }) => {
  await lastMonth(page)
  await pickDay(page, days[1])
  await expect(opener(page)).toBeDisabled()
  await set({ session: 'e2e' })
  await expect(opener(page)).toBeEnabled({ timeout: 8_000 })
  await preview(page, 'Acme 8:15-9:45, wrote the summary')
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Report saved.', { timeout: 20_000 })
  expect((await get()).posts).toHaveLength(1)
}))

test('a session key that is missing for a moment throws nothing away that was typed', async () => run({}, async ({ page, set }) => {
  await expect(page.locator('.tray-day-button').first()).toBeVisible()
  await button(page, 'Manual report').click()
  const comment = page.getByLabel('Comment', { exact: true })
  await comment.fill('A long comment that took some time to write')
  await set({ session: '' })
  await lastMonth(page)
  await page.waitForTimeout(1_000)
  await expect(comment).toHaveValue('A long comment that took some time to write')
  await set({ session: 'e2e' })
  await button(page, 'Next month').click()
  await page.waitForTimeout(1_000)
  await expect(comment).toHaveValue('A long comment that took some time to write')
  // Somebody else's session still leaves nothing behind.
  await set({ session: 'somebody-else' })
  await lastMonth(page)
  await expect(comment).toHaveCount(0)
}))

test('the sign-in ends inside a list: what is in HRS is said without codes, and only the rest is logged', async () => run({ user: 'dana', renew: 'renewed' }, async ({ page, app, get, hours }) => {
  await lastMonth(page)
  await preview(page, `Acme 9-12 from ${days[0]} to ${days[2]}, prepared the plan`)
  await expect(rows(page)).toHaveCount(3)
  // HRS saves the first day. The sign-in is over before that day is copied to Supabase.
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture
    ipcMain.removeHandler('supabase:prepareReportSync')
    ipcMain.handle('supabase:prepareReportSync', () => { if (!x.over) { x.over = true; x.signedIn = false } return 'snapshot' })
  })
  await button(page, 'Log 3 reports').click()
  await expect.poll(async () => { const now = await get(); return now.over && now.signedIn }, { timeout: 30_000 }).toBe(true)
  if (await opener(page).count()) await opener(page).click()
  await expect(note(page)).toContainText('Saved 1 of 3', { timeout: 20_000 })
  await expect(note(page)).not.toContainText(/[A-Z]+_[A-Z]+|Error/)
  await button(page, /^Continue with 2 left/).click()
  await button(page, /^Log 2 reports/).click()
  await expect.poll(async () => { const now = await hours(); return days.slice(0, 3).map(date => now[date].length) }, { timeout: 30_000 }).toEqual([1, 1, 1])
}))
