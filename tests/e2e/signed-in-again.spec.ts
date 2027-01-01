import { expect, test, type Page } from '@playwright/test'
import { createPeople, samePerson } from '../../src/people'
import { ownerAfter } from '../../src/smartStore'
import { button, days, lastMonth, month, opener, pickDay, preview, run, smart, tab, type Ctx } from './saving-app'

// HRS ended the sign-in while something was being written, and somebody signs in by hand. The work belongs to who wrote it.
const REMOVED = 'so what was not logged was removed.'
/** Whom HRS names for each sign-in, and after how long. The first one is "e2e", then come "byhand-1", "byhand-2" … */
async function people({ app, page, set }: Ctx, named: Record<string, string>) {
  await set({ named, nameAfter: 400 })
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture
    ipcMain.removeHandler('hrs:getSessionUser')
    ipcMain.handle('hrs:getSessionUser', async (_event, session: string) => {
      await new Promise(done => setTimeout(done, x.nameAfter))
      return session === x.session ? x.named[session] ?? '' : ''
    })
  })
  // The app started before with a name of its own test mode.
  await page.evaluate(() => localStorage.removeItem('hrs.connected-by.v1'))
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await lastMonth(page)
  await page.waitForTimeout(800)
}
const signIn = (page: Page) => page.getByRole('button', { name: 'Sign in to HRS', exact: true })
const text = (page: Page) => page.getByLabel('Describe work')
const note = (page: Page) => page.locator('.log-messages .tu-note')
async function ended({ page, set }: Ctx) {
  // A request that is still on its way would find out first, and then there is no screen left to press.
  await page.waitForTimeout(600)
  await set({ signedIn: false })
  // Log reads the month again each time it is opened.
  await tab(page, 'Settings').click()
  await tab(page, 'Log').click()
  await expect(signIn(page)).toBeVisible()
}
async function byHand({ page }: Ctx) {
  await signIn(page).click()
  await expect(page.locator('.tray-month-label')).toBeVisible()
  await tab(page, 'Log').click()
}
async function writeManual(page: Page) {
  await button(page, 'Manual report').click()
  await page.locator('#manual-project').click()
  await page.getByRole('option', { name: 'Core platform' }).click()
  await page.locator('#manual-start').fill('14:00')
  await page.locator('#manual-end').fill('15:30')
  await page.locator('#manual-comment').fill('Long text about the workshop')
}

test('HRS decides who signed in, and nobody is guessed', () => {
  const named = (session: string) => ({ a1: 'dana', a2: 'dana', b1: 'noam' } as Record<string, string>)[session] ?? ''
  const byHand = { session: 'a1', user: '', turn: 0 }, bySaved = { session: 'a1', user: 'dana', turn: 0 }
  expect(ownerAfter(byHand, 'a2', '', named)).toEqual({ session: 'a2', user: '', turn: 0 })
  expect(ownerAfter(byHand, 'b1', '', named).turn).toBe(1)
  expect(ownerAfter(byHand, 'not named', '', named).turn).toBe(1)
  // The saved user stays the same when somebody else signs in by hand, so it only counts when HRS says nothing.
  expect(ownerAfter(bySaved, 'b1', 'dana', named).turn).toBe(1)
  expect(ownerAfter(bySaved, 'not named', 'dana', named).turn).toBe(0)
  // The sign-in was good again without a new one.
  expect(samePerson({ session: 'c1', user: '' }, { session: 'c1', user: '' }, named)).toBe(true)
})

test('HRS is asked once for each sign-in, again when nothing came, and nobody waits for an answer that decides nothing', async () => {
  const asked: string[] = [], waiting: ((mark: string) => void)[] = []
  const people = createPeople(session => { asked.push(session); return new Promise((done, fail) => waiting.push(mark => mark === 'down' ? fail(Error('down')) : done(mark))) })
  await people.ask('')
  await Promise.all([people.ask('a1'), people.ask('a1')])
  waiting.shift()!('down')
  await expect.poll(() => asked).toEqual(['a1', 'a1'])
  waiting.shift()!('dana')
  await expect.poll(() => people.of('a1')).toBe('dana')
  await people.ask('a1')
  expect(asked).toHaveLength(2)
  // Now there is somebody to compare with.
  let known = false
  const next = people.ask('a2').then(() => { known = true })
  waiting.shift()!('')
  await expect.poll(() => asked).toHaveLength(4)
  expect(known).toBe(false)
  waiting.shift()!('')
  await next
  expect(people.of('a2')).toBe('')
  void people.ask('a2')
  expect(asked).toHaveLength(5)
})

test('the same person who signs in by hand finds the sentence and the draft again, and can log it', async () => run({}, async x => {
  const { page, set, hours } = x
  await people(x, { e2e: 'dana', 'byhand-1': 'dana' })
  await pickDay(page, days[0])
  await preview(page, 'Acme 9-10 design call')
  await smart(page).getByLabel('End', { exact: true }).fill('10:30')
  // HRS says it only when the report is sent.
  await set({ signedIn: false })
  await button(page, 'Log work').click()
  await expect(signIn(page)).toBeVisible()
  await byHand(x)
  await expect(text(page)).toHaveValue('Acme 9-10 design call')
  await expect(smart(page).getByLabel('End', { exact: true })).toHaveValue('10:30')
  await expect(note(page)).toHaveCount(0)
  expect((await hours())[days[0]]).toEqual([])
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved')
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:30 design call'])
}))

// HRS may name a person otherwise than the saved address does. The app cannot tell that from another person, so it signs in again.
test('a password that is saved while a report waits sends one request to the phone, at once, and the report is still there', async () => run({ user: 'dana@example.invalid', renew: 'renewed' }, async x => {
  const { app, page, get, hours } = x
  await people(x, { e2e: 'dana', renewed: 'dana' })
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture
    ipcMain.removeHandler('hrs:setCredentials')
    ipcMain.handle('hrs:setCredentials', () => { x.signedIn = false; x.session = '' })
  })
  await pickDay(page, days[0])
  await preview(page, 'Acme 9-10 design call')
  await smart(page).getByLabel('End', { exact: true }).fill('10:30')
  await tab(page, 'Settings').click()
  await page.getByRole('button', { name: /^HRS / }).click()
  const hrs = page.getByRole('group', { name: 'HRS', exact: true })
  await hrs.getByLabel('Password', { exact: true }).fill('invented')
  await hrs.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await get()).autoLogins).toBe(1)
  await tab(page, 'Log').click()
  await expect(text(page)).toHaveValue('Acme 9-10 design call')
  await expect(smart(page).getByLabel('End', { exact: true })).toHaveValue('10:30')
  await expect(note(page)).toHaveCount(0)
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved')
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:30 design call'])
  expect(await get()).toMatchObject({ autoLogins: 1 })
}))

// HRS refuses the old sign-in, or its cookie is gone altogether and the month of today is read first.
for (const [how, session] of [['refused', 'e2e'], ['forgotten', '']] as const)
test(`a manual report is offered again to the same person who signs in by hand (${how})`, async () => run({}, async x => {
  const { page, set } = x
  await people(x, { e2e: 'dana', 'byhand-1': 'dana' })
  if (session) await pickDay(page, days[1])
  else await button(page, 'Next month').click()
  await writeManual(page)
  if (session) await ended(x)
  else {
    await set({ signedIn: false, session })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(signIn(page)).toBeVisible()
  }
  await byHand(x)
  await expect(note(page)).toContainText('Unsent draft recovered')
  await expect(note(page)).toContainText('14:00–15:30')
  await button(page, 'Restore draft').click()
  await expect(page.locator('#manual-comment')).toHaveValue('Long text about the workshop')
  await expect(page.locator('#manual-project')).toHaveValue('Core platform')
}))

test('a manual report that is only offered waits for the same person through the next sign-in too', async () => run({}, async x => {
  const { page } = x
  await people(x, { e2e: 'dana', 'byhand-1': 'dana', 'byhand-2': 'dana', 'byhand-3': 'noam' })
  await pickDay(page, days[1])
  await writeManual(page)
  for (let time = 0; time < 2; time++) {
    await ended(x)
    await byHand(x)
    await expect(note(page)).toContainText('Unsent draft recovered')
    await expect(note(page)).toContainText('14:00–15:30')
  }
  await ended(x)
  await byHand(x)
  await expect(note(page)).toHaveText('The HRS account changed, ' + REMOVED + 'OK')
  await expect(page.getByText(/Unsent draft/)).toHaveCount(0)
}))

for (const [who, named, why] of [
  ['another person', { e2e: 'dana', 'byhand-1': 'noam' }, 'The HRS account changed, '],
  ['somebody whom HRS does not name', { e2e: 'dana' }, 'HRS did not say who signed in, ']
] as const) test(`${who} finds nothing of the one before, and a line says that it was removed`, async () => run({}, async x => {
  const { page, hours } = x
  await people(x, named)
  await pickDay(page, days[0])
  await writeManual(page)
  await preview(page, 'Acme 9-10 design call with Ron')
  await expect(button(page, 'Log work')).toBeEnabled()
  await ended(x)
  await byHand(x)
  await expect(note(page)).toHaveText(why + REMOVED + 'OK')
  await expect(opener(page)).toContainText('What did you do?')
  await expect(page.getByText(/Unsent draft|Long text|design call/)).toHaveCount(0)
  await opener(page).click()
  await expect(text(page)).toHaveValue('')
  await note(page).getByRole('button', { name: 'OK' }).click()
  await expect(note(page)).toHaveCount(0)
  expect((await hours())[days[0]]).toEqual([])

  // Nothing was written this time, so there is nothing to say.
  await ended(x)
  await byHand(x)
  await expect(opener(page)).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(note(page)).toHaveCount(0)
}))

test('a Slack message that did not arrive can be sent again after the next sign-in, by the same person only', async () => run({}, async x => {
  const { app, page, get } = x
  await app.evaluate(({ ipcMain }) => {
    for (const [name, answer] of Object.entries({
      'slack:getStatus': () => ({ configured: true, hasToken: true, accountScope: 'invented', mappings: { Northwind: { customerName: 'Northwind', channelId: 'C1' } } }),
      'slack:postCustomerUpdate': () => { throw Error('fetch failed') }
    })) { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...given) => (answer as any)(...given)) }
  })
  await people(x, { e2e: 'dana', 'byhand-1': 'dana', 'byhand-2': 'noam' })
  await pickDay(page, days[1])
  await writeManual(page)
  await button(page, 'Log work').click()
  const again = page.getByRole('button', { name: /Send to Slack again/ })
  await expect(again).toBeVisible()
  await ended(x)
  await byHand(x)
  await expect(again).toBeVisible()
  await ended(x)
  await byHand(x)
  await expect(page.locator('.tray-day-button').first()).toBeVisible()
  await page.waitForTimeout(1200)
  await expect(again).toHaveCount(0)
  expect((await get()).posts).toHaveLength(1)
}))

test('after "Send to Slack again" Smart Log no longer says that Slack failed', async () => run({}, async ({ app, page, get }) => {
  await app.evaluate(({ ipcMain }) => {
    let asked = 0
    for (const [name, answer] of Object.entries({
      'slack:getStatus': () => ({ configured: true, hasToken: true, accountScope: 'invented', mappings: { 'Acme Labs': { customerName: 'Acme Labs', channelId: 'C1' } } }),
      'slack:postCustomerUpdate': () => { if (!asked++) throw Error('fetch failed'); return { posted: true, channelId: 'C1', ts: '1.2' } }
    })) { ipcMain.removeHandler(name); ipcMain.handle(name, answer as () => unknown) }
  })
  await page.reload()
  await page.evaluate(() => { window.confirm = () => true })
  await preview(page, `Acme 9-12 ${days[1]}, prepared the page`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Slack notification failed')
  await page.getByRole('button', { name: /Send to Slack again/ }).click()
  await expect(smart(page)).toContainText('Slack sent.')
  await expect(page.getByText('Slack notification failed')).toHaveCount(0)
  expect((await get()).posts).toHaveLength(1)
}))

test('a Slack message that is sent again takes no other notice away', async () => run({ shared: [{}], jiraFail: [days[1]], slackOn: true, slackFail: true }, async ({ page, set }) => {
  await page.evaluate(() => {
    window.confirm = () => true
    // This computer cannot keep the change for Jira, so nobody brings it later.
    const keep = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) { if (key.startsWith('hrs.jira-edit.v1:')) throw Error('full'); keep.call(this, key, value) }
  })
  await preview(page, `Acme Launch page 9-12 ${days[1]}, prepared the page`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText('Slack notification failed', { timeout: 20_000 })
  await set({ slackFail: false })
  await page.getByRole('button', { name: /Send to Slack again/ }).click()
  await expect(smart(page)).toContainText('Report saved.Slack sent. Not in Jira DEMO-7. Add it there yourself.')
}))

const list = `Acme 9-12 from ${days[0]} to ${days[4]}, regular work`
async function stopped(x: Ctx) {
  const { page, get, set } = x
  await set({ pause: 500 })
  await preview(page, list)
  await button(page, 'Log 5 reports').click()
  await expect.poll(async () => (await get()).posts.length).toBe(2)
  await set({ signedIn: false })
  await expect(signIn(page)).toBeVisible()
  await set({ pause: 0 })
}

test('a list that stopped because HRS ended the sign-in goes on for the same person, and every day is saved once', async () => run({}, async x => {
  const { page, hours } = x
  await people(x, { e2e: 'dana', 'byhand-1': 'dana' })
  await stopped(x)
  await byHand(x)
  await expect(page.locator('.sbp-note')).toContainText('Saved 1 of 5')
  await expect(page.locator('body')).not.toContainText(/account/)
  await button(page, 'Continue with 4 left').click()
  await button(page, 'Log 4 reports').click()
  await expect(page.locator('.sbp-note')).toHaveText('All 4 reports saved.')
  const saved = await hours()
  for (const date of days) expect(saved[date]).toEqual(['101 09:00 12:00 regular work'])
}))

test('a stopped list does not claim that the account changed when HRS did not say who signed in', async () => run({}, async x => {
  const { page, hours } = x
  await people(x, { e2e: 'dana' })
  await stopped(x)
  await byHand(x)
  await opener(page).click()
  const alert = smart(page).getByRole('alert')
  await expect(alert).toContainText('HRS did not say who signed in, ' + REMOVED + ' Saved before: ')
  await expect(alert).toContainText('Not saved: ')
  await expect(note(page)).toHaveCount(0)
  await expect(text(page)).toHaveValue('')
  expect(Object.values(await hours()).flat()).toHaveLength(1)
}))

test('a day without an answer waits for the one who saved it, through every sign-in and a restart', async () => run({ mode: { [days[0]]: 'away' } }, async x => {
  const { page, set, hours } = x
  await people(x, { e2e: 'dana', 'byhand-1': 'dana', 'byhand-2': 'noam', 'byhand-3': 'dana' })
  await pickDay(page, days[0])
  await preview(page, 'Acme 9-10 design call')
  await button(page, 'Log work').click()
  await expect(smart(page).getByRole('alert')).toContainText('not clear yet whether this report')
  // The day says it where it is reported, and nothing else asks for anything.
  const waits = async (there: boolean) => {
    if (await page.locator('.tray-month-label').textContent() !== month.format('MMMM YYYY')) await lastMonth(page)
    await pickDay(page, days[0])
    await page.waitForTimeout(700)
    await (there ? expect(page.locator('.quick-report-day')) : expect(page.locator('.quick-report-day')).not).toContainText('waiting for HRS')
  }
  await waits(true)
  await ended(x)
  await byHand(x)
  await waits(true)
  // The day of one person is not told to another one.
  await ended(x)
  await byHand(x)
  await waits(false)
  // HRS ends the sign-in while the computer is off.
  await set({ signedIn: false })
  await page.reload()
  await expect(signIn(page)).toBeVisible()
  await byHand(x)
  await waits(true)
  // HRS answers again: nobody has to press anything.
  await set({ dayAway: false })
  await expect(page.locator('.quick-report-day')).not.toContainText('waiting for HRS', { timeout: 40_000 })
  expect((await hours())[days[0]]).toEqual([])
}))

test('a manual report without an answer is told again to the one who wrote it, and not to the next person', async () => run({ mode: { [days[0]]: 'away' } }, async x => {
  const { page } = x, told = note(page).filter({ hasText: 'not clear yet whether this report' })
  await people(x, { e2e: 'dana', 'byhand-1': 'dana', 'byhand-2': 'noam' })
  await pickDay(page, days[0])
  await writeManual(page)
  await button(page, 'Log work').click()
  await expect(told).toBeVisible()
  await ended(x)
  await byHand(x)
  await page.waitForTimeout(900)
  await expect(told).toContainText('This is checked by itself.')
  await ended(x)
  await byHand(x)
  // Only that somebody else is signed in now is left to say.
  await expect(note(page)).toHaveCount(1)
  await expect(note(page)).toContainText(REMOVED)
}))

/** A change that waits for Jira since before. Its report is not in HRS any more, so it is given up and told on Log. */
const waitsForJira = (page: Page, by: { mark: string; user: string }) => page.evaluate(([date, by]) => {
  const expectedAccount = JSON.stringify(['https://jira.example.invalid', 'me@example.invalid'])
  localStorage.setItem('hrs.jira-edit.v1:session-before:' + JSON.stringify([expectedAccount, 'DEMO-7', 'new:gone']), JSON.stringify({
    owner: 'session-before', by, date, issueKey: 'DEMO-7', worklogId: 'new:gone', seconds: 3600, comment: 'Not in HRS any more', expectedAccount,
    move: { issue: 'DEMO-7', started: date + 'T09:00:00.000+0200', step: 'adding', row: { taskId: 101, hours_HHMM: '01:00', comment: 'Not in HRS any more', reporting_from: 'OFFICE', projectInstance: '', from: '09:00', to: '10:00' } }
  }))
}, [days[0], by] as const)
const refusedByJira = (page: Page) => note(page).filter({ hasText: 'Jira DEMO-7 may not have the right hours' })
const waitingForJira = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.jira-edit.v1:')).length)

test('what Jira did not take is told to whoever noted it, after every sign-in and a restart, and to nobody else', async () => run({ shared: [{}] }, async x => {
  const { page, set } = x, told = refusedByJira(page)
  await people(x, { e2e: 'dana', 'byhand-1': 'noam', 'byhand-2': 'dana' })
  await waitsForJira(page, { mark: 'dana', user: '' })
  // HRS says only later who it is.
  await set({ nameAfter: 2500 })
  await page.reload()
  await expect(told).toBeVisible({ timeout: 20_000 })
  expect(await waitingForJira(page)).toBe(0)
  await page.waitForTimeout(2800)
  await ended(x)
  await byHand(x)
  // Also not as long as nobody knows who it is.
  await expect(told).toHaveCount(0)
  await page.waitForTimeout(3000)
  await expect(told).toHaveCount(0)
  await ended(x)
  await byHand(x)
  await expect(told).toBeVisible({ timeout: 10_000 })
  await page.reload()
  await expect(told).toBeVisible({ timeout: 10_000 })
  await page.getByRole('button', { name: 'OK', exact: true }).click()
  await page.reload()
  await expect(tab(page, 'Log')).toBeVisible()
  await page.waitForTimeout(3200)
  await expect(told).toHaveCount(0)
}))

test('what Jira did not take is told after a restart as well when HRS never names the person', async () => run({ shared: [{}], user: 'dana@example.invalid' }, async x => {
  const { page } = x, told = refusedByJira(page)
  await people(x, {})
  await waitsForJira(page, { mark: '', user: 'dana@example.invalid' })
  await page.reload()
  await expect(told).toBeVisible({ timeout: 20_000 })
  expect(await waitingForJira(page)).toBe(0)
  await page.reload()
  await expect(told).toBeVisible({ timeout: 10_000 })
}))

const calendar = (page: Page) => page.evaluate(() => window.hrs.setPreferences({ meetingsUsername: 'dana@example.invalid', meetingsPassword: 'invented' }))
async function accounts(page: Page) {
  await tab(page, 'Settings').click()
  const row = async (name: string) => (await page.getByRole('button', { name: new RegExp('^' + name + ' ') }).innerText()).replace(/\s+/g, ' ')
  return [await row('Jira'), await row('Calendar')]
}
const CONNECTED = [expect.stringContaining('me@example.invalid'), expect.stringContaining('dana@example.invalid')]
const NOT_CONNECTED = [expect.stringContaining('Connect'), expect.stringContaining('Connect')]

test('Jira and the calendar stay connected for one person, whenever HRS names them, and also when it does not', async () => run({}, async x => {
  const { page, set } = x
  await calendar(page)
  await people(x, {})
  await expect.poll(() => accounts(page), 'not named').toEqual(CONNECTED)
  await set({ named: { e2e: 'dana' }, nameAfter: 2500 })
  await page.reload()
  await expect.poll(() => accounts(page), 'not named yet').toEqual(CONNECTED)
  await page.waitForTimeout(3000)
  expect(await accounts(page), 'named late').toEqual(CONNECTED)
  await set({ nameAfter: 0 })
  for (const name of ['', 'dana']) {
    await set({ named: { 'byhand-1': '', 'byhand-2': name } })
    await ended(x)
    await byHand(x)
    await page.waitForTimeout(800)
    expect(await accounts(page), 'signed in again, named: ' + name).toEqual(CONNECTED)
  }
  await page.reload()
  await expect.poll(() => accounts(page), 'the next start').toEqual(CONNECTED)
}))

test('Jira and the calendar of one person do not serve the next one, and are there again when the first one is back', async () => run({ shared: [{}], meetings: [{
  subject: 'Weekly status', startTime: days[1] + ' 10:00:00', endTime: days[1] + ' 11:00:00', participants: 'Fixture Guest', attendeeEmails: [], attendanceEmails: [], attendanceCount: null
}] }, async x => {
  const { page, get, set, hours } = x
  await calendar(page)
  await people(x, { e2e: 'dana', 'byhand-1': 'noam', 'byhand-2': 'dana' })
  const meetings = button(page, '1 to report')
  await button(page, 'Sync Meetings').click()
  await expect(meetings).toBeVisible()
  await pickDay(page, days[0])
  await preview(page, 'Acme Launch page 9-12, regular work')
  await button(page, 'Log work').click()
  await expect(smart(page)).toContainText('Report saved')
  await expect.poll(async () => (await get()).jira.map((call: any) => call.kind)).toEqual(['add'])
  // A sync that the first one started ends only after the next one is there.
  await button(page, 'Close Smart Log').click()
  await set({ syncHeld: true })
  await button(page, 'Sync Meetings').click()

  await ended(x)
  await byHand(x)
  await expect(meetings).toHaveCount(0)
  await page.waitForTimeout(600)
  await set({ syncHeld: false })
  await expect(button(page, 'Sync Meetings')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(meetings).toHaveCount(0)
  expect(await accounts(page)).toEqual(NOT_CONNECTED)
  // An equal report of this person: its worklog is not the one that the app knows.
  await tab(page, 'Log').click()
  await pickDay(page, days[0])
  await button(page, 'Edit reports').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit', exact: true }).click()
  await dialog.getByLabel('End', { exact: true }).fill('11:00')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog.getByRole('status')).toContainText('Jira DEMO-7 may still have this report as it was. Look there yourself.')
  expect((await hours())[days[0]]).toEqual(['101 09:00 11:00 regular work'])
  expect((await get()).jira.map((call: any) => call.kind)).toEqual(['add'])
  await page.keyboard.press('Escape')

  await ended(x)
  await byHand(x)
  await expect(meetings).toBeVisible()
  expect(await accounts(page)).toEqual(CONNECTED)
}))

/** Jira with an account that can be disconnected and connected. */
const jiraAccount = ({ app }: Ctx) => app.evaluate(({ ipcMain }) => {
  const x = (globalThis as any).fixture, mock = (name: string, answer: (...given: any[]) => unknown) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_event, ...given) => answer(...given)) }
  x.jiraUser = 'me@example.invalid'
  mock('jira:getStatus', () => ({ configured: !!x.jiraUser, hasCredentials: !!x.jiraUser, baseUrl: 'https://jira.example.invalid', email: x.jiraUser || null }))
  mock('jira:setCredentials', (email: string) => { x.jiraUser = email; return true })
  mock('jira:clearCredentials', () => { x.jiraUser = ''; return true })
})
async function connectJira(page: Page, email: string) {
  await tab(page, 'Settings').click()
  await page.getByRole('button', { name: /^Jira / }).click()
  await page.getByRole('button', { name: 'Disconnect: Jira', exact: true }).click()
  const group = page.getByRole('group', { name: 'Jira', exact: true })
  await group.getByLabel('Jira e-mail').fill(email)
  await group.getByLabel('API token').fill('an invented token')
  await page.getByRole('button', { name: 'Connect: Jira', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Jira / })).toContainText(email)
}

test('whoever comes back keeps the own Jira and calendar, also when HRS does not name this sign-in', async () => run({}, async x => {
  const { page } = x
  await calendar(page)
  await people(x, { e2e: 'dana', 'byhand-1': 'noam', 'byhand-2': '' })
  expect(await accounts(page)).toEqual(CONNECTED)
  await ended(x)
  await byHand(x)
  await expect.poll(() => accounts(page), 'the next one').toEqual(NOT_CONNECTED)
  await ended(x)
  await byHand(x)
  await expect.poll(() => accounts(page), 'back, and not named').toEqual(CONNECTED)
  await page.waitForTimeout(1200)
  expect(await accounts(page), 'still').toEqual(CONNECTED)
}))

for (const [name, after] of [['', 'the first one has to connect again'], ['noam', 'and it stays the one of whom HRS names later']] as const)
test(`the Jira that somebody without a name connects is not the one of the person before: ${after}`, async () => run({}, async x => {
  const { page, set } = x
  await jiraAccount(x)
  await people(x, { e2e: 'dana', 'byhand-1': '', 'byhand-2': 'dana' })
  const jira = async () => (await accounts(page))[0]
  await ended(x)
  await byHand(x)
  await page.waitForTimeout(1200)
  await connectJira(page, 'noam@example.invalid')
  if (name) {
    await set({ named: { e2e: 'dana', 'byhand-1': name, 'byhand-2': 'dana' } })
    await tab(page, 'Log').click()
    await button(page, 'Previous month').click()
    await page.waitForTimeout(1200)
    expect(await jira()).toContain('noam@example.invalid')
  }
  await tab(page, 'Log').click()
  await ended(x)
  await byHand(x)
  await expect.poll(jira).toContain('Connect')
}))
