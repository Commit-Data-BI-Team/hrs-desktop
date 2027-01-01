import { expect, test, type Page } from '@playwright/test'
import type { ElectronApplication } from 'playwright'
import { button, days, lastMonth, month, pickDay, preview, row, run, smart, tab } from './saving-app'
import { answer, connectJira, EMAIL, jiraMain, SITE } from './jira-main'
import { openManualReport } from './manual-form'
import { hiddenTest } from './hidden-screens'

// Jira that does not answer for a while. Only a refused token disconnects anybody; everything else is waited for, and the
// hours are saved meanwhile. The window, the bridge and electron/ipc/jira.ts are the real ones, only Jira itself is invented.

test.setTimeout(90_000)
const PAGE = '<html><body>Service Unavailable</body></html>'
const LATER = 'Saved in HRS. Jira gets it later.'
type Trouble = null | 'network' | 'wait' | { status: number; body?: unknown; /** Jira knows the account, and refuses only this. */ worklogs?: true }

/** A Jira with one work item. `trouble` is what it answers to everything; with 'wait' the test answers who is signed in.
    With `lost` a worklog is written, and only the answer does not arrive. */
async function jiraWithTrouble(trouble: Trouble) {
  const x = { trouble, lost: false, worklogs: [] as any[], waiting: [] as ((value: Response) => void)[] }
  const main = await jiraMain(async (url, options) => {
    if (x.trouble === 'network') throw new TypeError('fetch failed')
    if (x.trouble === 'wait') return url.pathname === '/rest/api/3/myself' ? new Promise<Response>(done => x.waiting.push(done)) : answer(PAGE, 503)
    if (x.trouble && (!x.trouble.worklogs || url.pathname.endsWith('/worklog'))) return answer(x.trouble.body ?? PAGE, x.trouble.status)
    if (url.pathname === '/rest/api/3/myself') return { accountId: 'u-dana', displayName: 'Dana Example' }
    if (url.pathname === '/rest/api/3/mypermissions') return { permissions: { DELETE_OWN_WORKLOGS: { havePermission: true } } }
    const one = x.worklogs.findIndex(({ id }) => url.pathname.endsWith('/worklog/' + id))
    if (one >= 0) return options.method === 'DELETE' ? (x.worklogs.splice(one, 1), {}) : x.worklogs[one]
    if (url.pathname.endsWith('/worklog')) {
      if (options.method !== 'POST') return { startAt: 0, total: x.worklogs.length, worklogs: x.worklogs }
      const worklog = { id: String(9000 + x.worklogs.length), author: { accountId: 'u-dana' }, ...JSON.parse(String(options.body)) }
      x.worklogs.push(worklog)
      if (x.lost) throw new TypeError('fetch failed')
      return worklog
    }
    return answer({ errorMessages: ['Not in this test'] }, 404)
  })
  return Object.assign(x, main)
}
const start = async (app: ElectronApplication, page: Page, jira: Awaited<ReturnType<typeof jiraWithTrouble>>) => {
  await connectJira(app, jira)
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
}
const needsYou = (page: Page) => page.getByRole('region', { name: 'What needs you', exact: true })
const jiraRow = (page: Page) => page.getByRole('button', { name: /^Jira / })
const questions = (asked: string[]) => asked.filter(line => line === 'GET /rest/api/3/myself').length

test('only 401 says that the sign-in is wrong; whatever else happens keeps the connection and is said', async () => {
  const says = async (trouble: Trouble) => {
    const jira = await jiraWithTrouble(trouble)
    const { configured, hasCredentials, email, problem } = await jira.call('jira:getStatus')
    expect([hasCredentials, email, questions(jira.asked)]).toEqual([true, EMAIL, 1])
    return [configured, problem ?? null]
  }
  expect(await says(null)).toEqual([true, null])
  expect(await says({ status: 403, body: { errorMessages: ['No access'] } })).toEqual([true, 'JIRA 403: {"errorMessages":["No access"]}'])
  expect(await says({ status: 404 })).toEqual([true, `JIRA 404: ${PAGE}`])
  // A busy Jira is asked once and not again and again.
  expect(await says({ status: 429, body: 'Rate limit exceeded' })).toEqual([true, 'JIRA 429: Rate limit exceeded'])
  expect(await says({ status: 503 })).toEqual([true, `JIRA 503: ${PAGE}`])
  expect(await says('network')).toEqual([true, 'fetch failed'])
  expect(await says({ status: 401 })).toEqual([false, 'JIRA_AUTH_REQUIRED'])

  // Who is connected is told without a question to Jira, also while it does not answer.
  const silent = await jiraWithTrouble('wait')
  expect(await silent.call('jira:getStatus', { ask: false })).toMatchObject({ configured: true, hasCredentials: true, email: EMAIL, baseUrl: SITE, problem: null })
  expect(silent.asked).toEqual([])
  const nobody = await jiraMain(() => { throw Error('Nobody is connected') }, { token: null })
  expect(await nobody.call('jira:getStatus')).toMatchObject({ configured: false, hasCredentials: false, email: null, problem: null })
})

test('a refused token does not make a worklog, an epic or a work item look missing', async () => {
  // Jira answers a token that it no longer takes like nobody: it knows no issue, and its lists are empty. Only /myself says 401.
  let who = 401
  const jira = await jiraMain(url => (url.pathname === '/rest/api/3/myself' ? answer({ accountId: 'u-dana' }, who)
    : url.pathname === '/rest/api/3/search/jql' ? { issues: [], isLast: true } : answer({ errorMessages: ['Issue does not exist.'] }, 404)))
  const worklogs = [['jira:getIssueWorklogs', 'DEMO-7', true], ['jira:getIssueWorklogs', 'DEMO-7'],
    ['jira:addWorklog', { issueKey: 'DEMO-7', started: '2026-12-20T09:00:00.000+0200', seconds: 3600, comment: 'prepared the page' }]]
  const lists = [['jira:getEpics'], ['jira:getWorkItems', 'DEMO-1'], ['jira:getWorkItems', 'DEMO-1', true], ['jira:getWorkItemDetails', 'DEMO-1']]
  const say = (calls: any[][]) => Promise.all(calls.map(([name, ...args]) => jira.call(name, ...args).catch(error => error.message.split(':')[0])))
  expect(await say([...worklogs, ...lists, ['jira:findWorklogsForDate', '2026-12-20']])).toEqual(Array(8).fill('JIRA_AUTH_REQUIRED'))
  // Nobody knows then who asks.
  who = 503
  expect(await say([...worklogs, ...lists])).toEqual(Array(7).fill('JIRA 503'))
  // A site that is switched off says 404 to everything, and that is no answer about a worklog.
  for (who of [404, 410]) expect(await say(worklogs)).toEqual(Array(3).fill('JIRA 503'))
  // An account that Jira knows, but does not let in.
  who = 403
  expect(await say(worklogs)).toEqual(Array(3).fill('JIRA 404'))
  // One question for each answer that says nothing, and none for a list that is known.
  who = 200
  const before = questions(jira.asked)
  expect(await say(worklogs)).toEqual(Array(3).fill('JIRA 404'))
  for (const again of [false, true]) expect(await say(lists.slice(0, 3)), String(again)).toEqual([[], [], []])
  expect(questions(jira.asked) - before).toBe(6)
})

test('Jira that was away at the start: the report is saved, its worklog waits, and nobody has to sign in again', async () => run({ shared: [{}] }, async ({ app, page, get, hours }) => {
  const jira = await jiraWithTrouble({ status: 503 })
  await start(app, page, jira)
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toHaveText('JiraCould not be reached')
  await expect(needsYou(page)).toContainText('Jira is not available at the moment. Try again later. You stay connected.')
  await expect(needsYou(page).getByLabel(/token/i)).toHaveCount(0)

  // The report of a shared task goes to HRS, and only its worklog is still missing.
  await tab(page, 'Log').click()
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[0]}, prepared the page`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page)).toContainText(LATER, { timeout: 20_000 })
  expect((await hours())[days[0]]).toEqual([`101 09:00 12:00 prepared the page`])
  expect(jira.worklogs).toEqual([])
  await button(page, 'Close Smart Log').click()
  await tab(page, 'Settings').click()
  // Only the account is named here, not the day that waits.
  await expect(needsYou(page).getByRole('button')).toHaveCount(2)
  await expect(needsYou(page).getByRole('button', { name: /^Jira|^Try again: Jira$/ })).toHaveCount(2)

  // Jira is back. The worklog goes by itself, once.
  jira.trouble = null
  await button(page, 'Try again: Jira').click()
  await expect(jiraRow(page)).toContainText(EMAIL)
  await expect(needsYou(page)).toContainText('Connected')
  await expect.poll(() => jira.worklogs.length, { timeout: 20_000 }).toBe(1)
  await page.waitForTimeout(1500)
  expect(jira.worklogs).toMatchObject([{ timeSpentSeconds: 3 * 3600 }])
  expect((await get()).posts).toHaveLength(1)
}))

test('every worklog that waited for Jira arrives once, by itself, also after a try too early and a restart', async () => run({ shared: [{}] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble({ status: 503 })
  await start(app, page, jira)
  await page.evaluate(() => { window.confirm = () => true })
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-10 ${days[0]}, part one; Acme Launch page 10-12 ${days[0]}, part two`)
  await smart(page).getByRole('button', { name: 'Log 2 reports', exact: true }).click()
  await expect(smart(page)).toContainText('All 2 reports saved.', { timeout: 20_000 })
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 part one', '101 10:00 12:00 part two'])
  // The next start tries them at once, and Jira is still away.
  // One question is the one of the start. The other one is the try, which first asks Jira who it is.
  const before = questions(jira.asked)
  await page.reload()
  await expect.poll(() => questions(jira.asked), { timeout: 20_000 }).toBeGreaterThan(before + 1)
  expect(jira.worklogs).toEqual([])
  jira.trouble = null
  await tab(page, 'Settings').click()
  await button(page, 'Try again: Jira').click()
  const there = () => jira.worklogs.map(({ started, timeSpentSeconds }) => [started.slice(11, 16), timeSpentSeconds / 3600]).sort()
  await expect.poll(there, { timeout: 20_000 }).toEqual([['09:00', 1], ['10:00', 2]])
  await page.reload()
  await expect(tab(page, 'Log')).toBeVisible()
  await page.waitForTimeout(2500)
  expect(there()).toEqual([['09:00', 1], ['10:00', 2]])
}))

test('a report that was deleted and logged again while its worklog waited is in Jira once', async () => run({ shared: [{}] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble({ status: 503 })
  await start(app, page, jira)
  await page.evaluate(() => { window.confirm = () => true })
  await lastMonth(page)
  await pickDay(page, days[0])
  const log = async () => {
    await preview(page, `Acme Launch page 9-12 ${days[0]}, prepared the page`)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect(smart(page)).toContainText(jira.trouble ? LATER : 'Report saved.', { timeout: 20_000 })
    await button(page, 'Close Smart Log').click()
  }
  await log()
  jira.trouble = null
  await button(page, 'Edit reports').click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Deleted from HRS')
  await page.getByRole('dialog').press('Escape')
  await log()
  expect((await hours())[days[0]]).toEqual(['101 09:00 12:00 prepared the page'])
  await expect.poll(() => jira.worklogs.length).toBe(1)
  // The worklog of the first report went to Jira before the deletion, and away with it. The next start adds no other one.
  await page.reload()
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.jira-edit.v1:')).length), { timeout: 20_000 }).toBe(0)
  expect(jira.worklogs.map(worklog => worklog.timeSpentSeconds / 3600)).toEqual([3])
}))

test('Jira is asked again when the window opens, and a report that needs it is not refused before that', async () => run({ shared: [{}] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble('network')
  await start(app, page, jira)
  await tab(page, 'Settings').click()
  await expect(needsYou(page)).toContainText('There is no connection to Jira. Check your internet. You stay connected.')
  const opened = () => app.evaluate(({ BrowserWindow }) => { for (const window of BrowserWindow.getAllWindows()) window.webContents.send('app:trayOpened') })
  jira.trouble = null
  const epics = () => jira.asked.filter(line => line.includes('Epic')).length, without = epics()
  await opened()
  await expect(jiraRow(page)).toContainText(EMAIL)
  await expect.poll(epics).toBeGreaterThan(without) // They did not come either.
  // An answer that came is not asked for again each time.
  const before = questions(jira.asked)
  await opened()
  await page.evaluate(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
  await page.waitForTimeout(400)
  expect(questions(jira.asked)).toBe(before)

  // A token that is refused is said to be refused. Jira accepts it again a moment later, and the report finds that out.
  jira.trouble = { status: 401 }
  await page.reload()
  await tab(page, 'Settings').click()
  await expect(needsYou(page)).toContainText('Could not sign in')
  await expect(needsYou(page)).toContainText('Jira did not accept the saved token. It may have expired.')
  await expect(needsYou(page).getByLabel('New API token', { exact: true })).toBeVisible()
  const refused = questions(jira.asked)
  await opened()
  await page.waitForTimeout(300)
  expect(questions(jira.asked)).toBe(refused) // The same token would be refused again.
  jira.trouble = null
  await tab(page, 'Log').click()
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[1]}, prepared the page`)
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect.poll(async () => (await hours())[days[1]]).toEqual(['101 09:00 12:00 prepared the page'])
  await expect.poll(() => jira.worklogs.length).toBe(1)
}))

test('a Jira user without access is told so and does not lose the sign-in', async () => run({ shared: [{}] }, async ({ app, page }) => {
  const jira = await jiraWithTrouble({ status: 403, body: { errorMessages: ['No access'] } })
  await start(app, page, jira)
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toHaveText('JiraRefused this account')
  await expect(needsYou(page)).toContainText('Jira refused this account. Ask your Jira administrator for access.')
  await jiraRow(page).click()
  await expect(button(page, 'Disconnect: Jira')).toBeVisible()
  await expect(page.locator('.set')).not.toContainText(/JIRA|errorMessages|token/)
}))

test('an answer after the wait of the start still counts, with its real reason, and only the newest one', async () => run({ shared: [{}] }, async ({ app, page }) => {
  const jira = await jiraWithTrouble('wait')
  await connectJira(app, jira)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect.poll(() => jira.waiting.length).toBe(1)
  await page.clock.runFor(13_000)
  await tab(page, 'Settings').click()
  await expect(needsYou(page)).toContainText('Jira has not answered yet. You stay connected.')

  // The first question is answered only now: its reason stands there instead of "not answered".
  jira.waiting.shift()!(answer({ errorMessages: ['No access'] }, 403))
  await expect(needsYou(page)).toContainText('Jira refused this account.')

  // Asked twice, the older answer does not take the place of the newer one.
  await button(page, 'Try again: Jira').click()
  await expect.poll(() => jira.waiting.length).toBe(1)
  await page.clock.runFor(13_000)
  await expect(needsYou(page)).toContainText('Jira has not answered yet.')
  await button(page, 'Try again: Jira').click()
  await expect.poll(() => jira.waiting.length).toBe(2)
  const [older, newer] = jira.waiting.splice(0)
  newer(answer({ accountId: 'u-dana' }))
  await expect(jiraRow(page)).toContainText(EMAIL)
  older(answer(PAGE, 503))
  await page.waitForTimeout(300)
  await expect(jiraRow(page)).toContainText(EMAIL)
}))

/** Nothing is known about Jira: the Keychain holds everything back until its password was typed, also the name of the account. */
const holdStatus = (app: ElectronApplication) => app.evaluate(({ ipcMain }) => {
  const held: ((status: unknown) => void)[] = Object.assign(globalThis, { held: [] }).held
  ipcMain.removeHandler('jira:getStatus')
  ipcMain.handle('jira:getStatus', () => new Promise(done => held.push(done)).then(status => { if (status instanceof Error) throw status; return status }))
})

test('a failure that comes after the wait of the start is told with its own reason', async () => run({ shared: [{}] }, async ({ app, page }) => {
  await holdStatus(app)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await page.clock.runFor(16_000)
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toContainText('Checking…')
  await app.evaluate(() => { for (const done of (globalThis as any).held.splice(0)) done(Error('fetch failed')) })
  await expect(jiraRow(page)).toHaveText('JiraCould not be reached')
  await expect(needsYou(page)).toContainText('There is no connection to Jira. Check your internet.')
}))

hiddenTest('while nobody knows yet whether Jira is connected, Sprint does not send anybody to Settings', async () => run({ shared: [{}] }, async ({ app, page }) => {
  await holdStatus(app)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await page.clock.runFor(16_000)
  await tab(page, 'Sprint').click()
  const sprint = page.locator('.sprint-board-root')
  await expect(sprint).toHaveText('Jira has not answered yet. Try again')
  await sprint.getByRole('button', { name: 'Try again' }).click()
  await expect(sprint).toHaveText('Jira has not answered yet. Trying…')
  await app.evaluate(() => {
    for (const done of (globalThis as any).held.splice(0)) done({ configured: false, hasCredentials: false, email: null, baseUrl: '', projectKey: 'DEMO', projectKeys: ['DEMO'], problem: null })
  })
  await expect(sprint).toHaveText('Sprint needs Jira. Open Settings')
}))

test('while nobody knows yet whether Jira is connected, an update does not ask to switch it on', async () => run({ shared: [{}] }, async ({ app, page }) => {
  await holdStatus(app)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await page.clock.runFor(16_000)
  await openManualReport(page)
  await page.locator('#manual-project').fill('Website')
  await page.getByRole('option', { name: /Website revamp/ }).click()
  await page.getByLabel('Comment', { exact: true }).fill('The new page is online.')
  await button(page, 'Update Jira and Slack').click()
  const sheet = page.getByRole('dialog', { name: 'Update Jira and Slack', exact: true })
  await expect(sheet.getByText('Checking…', { exact: true })).toBeVisible()
  await expect(sheet.locator('.tu-go')).toHaveAttribute('aria-disabled', 'true')
  await expect(sheet.getByText(/^Still needed/)).toHaveCount(0)
  await sheet.getByRole('textbox', { name: 'Update' }).fill('')
  await expect(sheet.getByText('Still needed: a text', { exact: true })).toBeVisible()
  await sheet.getByRole('textbox', { name: 'Update' }).fill('The new page is online.')
  await app.evaluate(() => {
    for (const done of (globalThis as any).held.splice(0)) done({ configured: false, hasCredentials: false, email: null, baseUrl: '', projectKey: 'DEMO', projectKeys: ['DEMO'], problem: null })
  })
  await expect(sheet.getByText('Still needed: Jira or Slack switched on', { exact: true })).toBeVisible()
}))

const meeting = (date: string) => ({
  subject: 'Weekly status', startTime: `${date} 10:00:00`, endTime: `${date} 11:00:00`, participants: 'Fixture Guest',
  attendeeEmails: ['guest@example.invalid'], attendanceEmails: [], attendanceCount: null
})
/** Opens the next meeting that is not reported yet, for the shared task. */
async function openMeeting(page: Page) {
  await page.getByRole('button', { name: /^Log Weekly status/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Log meeting', exact: true })
  for (const [field, option] of [['Project', /Website revamp/], ['Task', /Launch page/]] as const) {
    await dialog.getByRole('textbox', { name: field, exact: true }).click()
    await page.getByRole('option', { name: option }).first().click()
  }
  return { dialog, log: dialog.getByRole('button', { name: 'Log meeting', exact: true }) }
}

test('before Jira has answered, a report and a meeting that need it do not say that it has to be connected', async () => run({ shared: [{}], meetings: [meeting(days[1])] }, async ({ app, page, get, hours }) => {
  const tell = (status: { configured: boolean; hasCredentials: boolean; email: string | null }) => app.evaluate((_, status) => {
    for (const done of (globalThis as any).held.splice(0)) done({ baseUrl: '', projectKey: 'DEMO', projectKeys: ['DEMO'], problem: null, ...status })
  }, status)
  const asked = () => app.evaluate(() => (globalThis as any).held.length)
  await holdStatus(app)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await page.clock.runFor(16_000)
  await lastMonth(page)
  await preview(page, `Acme Launch page 9-12 ${days[0]}, prepared the page`)
  const log = async () => {
    const before = await asked()
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    await expect.poll(asked).toBeGreaterThan(before)
  }
  await log()
  await page.clock.runFor(16_000)
  const silent = 'Jira has not answered yet. If your Mac asks for the Keychain, allow it, then try again.'
  await expect(smart(page)).toContainText('The report was not saved. ' + silent)

  await button(page, 'Close Smart Log').click()
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  const { dialog, log: logMeeting } = await openMeeting(page)
  await expect(dialog.getByText('Jira has not answered yet.', { exact: true })).toBeVisible()
  const before = await asked()
  await logMeeting.click()
  await expect.poll(asked).toBeGreaterThan(before)
  await page.clock.runFor(16_000)
  await expect(dialog.getByRole('alert')).toHaveText('Nothing was logged. ' + silent)
  expect((await get()).posts).toEqual([])

  // What the answer says counts, also when it comes during the press.
  await logMeeting.click()
  await tell({ configured: false, hasCredentials: false, email: null })
  await expect(dialog.getByRole('alert')).toHaveText('Nothing was logged. Connect Jira and select a work item before logging these meetings.')
  await expect(dialog.getByText('Connect Jira in Settings to log meetings there.', { exact: true })).toBeVisible()
  await logMeeting.click()
  await expect.poll(asked).toBeGreaterThan(0)
  await tell({ configured: true, hasCredentials: true, email: 'dana@example.invalid' })
  await expect(dialog).toHaveCount(0)
  expect((await hours())[days[1]]).toHaveLength(1)
  expect((await get()).worklogs.map((w: any) => w.issueKey)).toEqual(['DEMO-7'])
}))

test('a token that Jira refuses while something is changed is asked for in Settings', async () => run({ shared: [{}] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble(null)
  await start(app, page, jira)
  await lastMonth(page)
  await pickDay(page, days[0])
  const log = async (words: string) => {
    await preview(page, words)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  }
  await log('Acme Launch page 9-12, prepared the page')
  await expect(smart(page)).toContainText('Report saved')
  await button(page, 'Close Smart Log').click()
  jira.trouble = { status: 503 }
  await log('Acme Launch page 14-15, wrote the text')
  await expect(smart(page)).toContainText(LATER)
  await button(page, 'Close Smart Log').click()
  const kept = (await hours())[days[0]]

  // The report has a worklog, so Jira is asked before anything is deleted.
  jira.trouble = { status: 401 }
  await page.evaluate(() => { window.confirm = () => true })
  await button(page, 'Edit reports').click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('button', { name: 'Delete', exact: true }).first().click()
  await expect(editor).toContainText('Jira ended the sign-in. Nothing was deleted. Create a new token and connect again.')
  expect((await hours())[days[0]]).toEqual(kept)
  await editor.press('Escape')
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toHaveText('JiraCould not sign in')
  // An ended sign-in is no refusal: the worklog that waited is not lost, and goes as soon as Jira knows the person again.
  await page.reload()
  await expect(tab(page, 'Log')).toBeVisible()
  await page.waitForTimeout(1500)
  expect(jira.worklogs).toHaveLength(1)
  jira.trouble = null
  await page.reload()
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toContainText(EMAIL)
  await expect.poll(() => jira.worklogs.map(({ timeSpentSeconds }) => timeSpentSeconds / 3600), { timeout: 20_000 }).toEqual([3, 1])
}))

test('a report that can have a worklog is not deleted before Jira was asked, and whoever has no Jira any more disconnects it', async () => run({
  mapped: { 'Acme Labs': 'DEMO-1' }, held: { [days[0]]: [row(101, '09:00', '12:00', 'prepared the page')] },
  // Another computer added it, so nothing is known about it here.
  worklogs: [{ id: '7', issueKey: 'DEMO-7', authorId: 'me', started: `${days[0]}T09:00:00.000`, seconds: 10800, comment: 'prepared the page' }]
}, async ({ app, page, hours, get }) => {
  // null: no answer, as long as the Mac waits for the password of the Keychain.
  const jiraSays = (status: { configured: boolean; hasCredentials: boolean } | null) => app.evaluate(({ ipcMain }, status) => {
    ipcMain.removeHandler('jira:getStatus')
    ipcMain.handle('jira:getStatus', () => status ? { ...status, email: 'me@example.invalid', baseUrl: 'https://jira.example.invalid', problem: null } : new Promise(() => {}))
  }, status)
  const editor = page.getByRole('dialog'), questions = () => page.evaluate(() => (window as any).questions as string[])
  const open = async () => {
    await page.reload()
    await page.evaluate(() => {
      const questions: string[] = []
      Object.assign(window, { questions, confirm: (text: string) => { questions.push(text); return !text.includes('DEMO-7') } })
      return window.hrs.setTrayPinned(true)
    })
  }
  const remove = async () => {
    await tab(page, 'Log').click()
    if (!(await page.locator('.tray-month-label').textContent())?.includes(month.format('MMMM'))) await lastMonth(page)
    await pickDay(page, days[0])
    await button(page, 'Edit reports').click()
    await editor.getByRole('button', { name: 'Delete', exact: true }).click()
  }
  const kept = async (says: string) => {
    await expect(editor.getByRole('status')).toContainText(': ' + says)
    expect((await hours())[days[0]]).toEqual(['101 09:00 12:00 prepared the page'])
    await editor.press('Escape')
  }
  await jiraSays(null)
  await page.clock.install()
  await open()
  await page.clock.runFor(16_000)
  await remove()
  await kept('Jira has not answered yet. Nothing was deleted. If your Mac asks for the Keychain, allow it, then try again.')
  await jiraSays({ configured: true, hasCredentials: true })
  await remove()
  await kept('Nothing was deleted.')
  expect((await questions()).at(-1)).toContain('Jira has a worklog that may belong to this report (DEMO-7).')

  // The next start: Jira refuses the token.
  await jiraSays({ configured: false, hasCredentials: true })
  await open()
  await remove()
  await kept('Connect Jira in Settings first. Nothing was deleted. This report may have a worklog there.')
  await tab(page, 'Settings').click()
  await expect(jiraRow(page)).toHaveText('JiraCould not sign in')
  await jiraRow(page).click()
  await button(page, 'Disconnect: Jira').click()
  await expect(jiraRow(page)).toHaveText('JiraWorklogs')
  await expect(page.locator('.set').getByRole('alert')).toHaveCount(0)
  await remove()
  await expect.poll(async () => (await hours())[days[0]]).toEqual([])
  expect((await get()).worklogs).toHaveLength(1)
  expect((await questions()).filter(text => text.includes('DEMO-7'))).toEqual([])
}))

test('the worklog of a meeting waits as well, and a lost answer does not write it twice', async () => run({ shared: [{}], meetings: [meeting(days[0]), meeting(days[1])] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble({ status: 503 })
  await start(app, page, jira)
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '2 to report').click()
  const said = page.locator('.log-messages').getByRole('status')
  await (await openMeeting(page)).log.click()
  await expect(said).toHaveText('Meeting logged. Jira gets it later.', { timeout: 20_000 })
  jira.trouble = null
  jira.lost = true
  await (await openMeeting(page)).log.click()
  await expect.poll(async () => (await hours())[days[1]]?.length, { timeout: 20_000 }).toBe(1)
  await expect(said).toHaveText('Meeting logged. Jira gets it later.', { timeout: 20_000 })
  jira.lost = false
  expect([(await hours())[days[0]], (await hours())[days[1]]]).toEqual([['101 10:00 11:00 Weekly status'], ['101 10:00 11:00 Weekly status']])
  expect(jira.worklogs).toHaveLength(1)
  await page.reload()
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('hrs.jira-edit.v1:')).length), { timeout: 20_000 }).toBe(0)
  expect(jira.worklogs.map(({ started, timeSpentSeconds }) => [started.slice(0, 10), timeSpentSeconds / 3600]).sort()).toEqual([[days[0], 1], [days[1], 1]])
}))

test('somebody else who signs in to HRS while Jira is asked does not get the report', async () => run({ shared: [{}], meetings: [meeting(days[0])] }, async ({ app, page, get, set }) => {
  await holdStatus(app)
  await page.clock.install()
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await page.clock.runFor(16_000)
  await lastMonth(page)
  await button(page, 'Sync Meetings').click()
  await button(page, '1 to report').click()
  const { dialog, log } = await openMeeting(page)
  const asked = await app.evaluate(() => (globalThis as any).held.length)
  await log.click()
  await expect.poll(() => app.evaluate(() => (globalThis as any).held.length)).toBeGreaterThan(asked)
  // The window loads the month of the other person before Jira answers.
  await set({ session: 'somebody-else' })
  await page.evaluate(() => document.querySelector<HTMLElement>('[aria-label="Next month"]')!.click())
  await expect(page.locator('.tray-month-label')).not.toHaveText(month.format('MMMM YYYY'))
  await page.waitForTimeout(500)
  await app.evaluate(() => {
    for (const done of (globalThis as any).held.splice(0)) done({ configured: true, hasCredentials: true, email: 'dana@example.invalid', baseUrl: '', projectKey: 'DEMO', projectKeys: ['DEMO'], problem: null })
  })
  await expect(dialog.getByRole('alert')).toContainText('This day changed in HRS.')
  expect((await get()).posts).toEqual([])
}))

test('only what Jira refuses for good is a warning, with its reason; everything else comes later', async () => run({ shared: [{}] }, async ({ app, page, hours }) => {
  const jira = await jiraWithTrouble(null)
  await start(app, page, jira)
  await expect.poll(() => questions(jira.asked)).toBe(1)
  await lastMonth(page)
  let hour = 7
  for (const [trouble, words] of [
    [{ status: 502, body: '<html><head><title>502 Bad Gateway</title></head><body>gateway</body></html>' }, 'Jira gets it later.'],
    [{ status: 400, body: { errorMessages: [], errors: { comment: 'Comment is required.' } }, worklogs: true }, 'Jira DEMO-7 stays as it is. Jira refused it: Comment is required.'],
    [{ status: 401 }, 'Jira gets it once it is connected again in Settings.']
  ] as [Trouble, string][]) {
    jira.trouble = trouble
    await preview(page, `Acme Launch page ${hour}-${hour + 1} ${days[0]}, prepared part ${hour++}`)
    await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
    const refused = words.includes('refused')
    await expect(smart(page).getByText(refused ? words : 'Saved in HRS. ' + words, { exact: true })).toBeVisible({ timeout: 20_000 })
    await button(page, 'Close Smart Log').click()
    // Only what nobody brings later stays on Log.
    const stays = page.locator('.log-messages').getByRole('alert')
    if (refused) await expect(stays).toHaveText('Saved in HRS. ' + words)
    else await expect(stays).toHaveCount(0)
  }
  expect((await hours())[days[0]]).toHaveLength(3)
  expect(jira.worklogs).toEqual([])
}))
