import { expect, test, type Locator } from '@playwright/test'
import { _electron as electron, type ElectronApplication, type Page } from 'playwright'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { stageDay } from '../../src/dayRecovery'
import { onPhone, phoneTest } from './phone-look'

// The Settings screen in the real app, with invented data only. For the window it is always Wednesday 23 December 2026, 15:00.
const TODAY = '2026-12-23'
const ACCOUNTS = ['HRS', 'Team data', 'Calendar', 'Jira', 'Slack']
const LONG = 'Maple Foods International Holdings and Partners'
const REJECTED = 'Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.'
const NEWS = ['Reports load faster.', 'The calendar shows holidays by name.', 'Fixes for the Jira connection.']

type Seed = {
  /** Values of the invented services, see `x` below. */
  world?: Record<string, unknown>
  hidden?: string[]
  /** Days that wait for the team data, and what else the window remembers. */
  pending?: string[]
  store?: Record<string, unknown>
}
type Screen = { app: ElectronApplication; page: Page; get: (name: string) => Promise<any>; set: (values: object) => Promise<void> }

const waits = (date: string) => `e2e-manager|1|${date}`
/** Every finished workday in HRS has this one. */
const REPORT = {
  taskId: 101, taskName: 'Design sync', projectInstance: 'Website revamp', reporting_from: 'OFFICE', hours_HHMM: '09:00', comment: 'Design work', from: '09:00', to: '18:00'
}

async function start(run: (screen: Screen) => Promise<void>, seed: Seed = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hrs-settings-'))
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${dir}`],
    env: { ...process.env, HRS_E2E: '1', HRS_SPRINT_E2E: '1', E2E_USE_FILE: '1' }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(8_000)
    await page.clock.setFixedTime(new Date(`${TODAY}T15:00:00`))
    await app.evaluate(({ ipcMain }, { world, long, report }) => {
      const x: any = {
        storing: true, number: 1, signedIn: true, away: '', tries: 0, // `away`: the text of an error of the team data
        jira: true, sync: 'ok', calls: [], held: [], hold: false,
        slack: { 'Orchid Bank': 'orchid-ledger', 'סופרמרקט הדגמה': 'retail-demo' },
        update: { state: 'idle', message: 'You are up to date.', currentVersion: '1.0.31' },
        ai: { phase: 'ready', notice: false, engineBytes: 0 },
        ...world
      }
      Object.assign(globalThis, { fixture: x })
      const mock = (name: string, answer: (...args: any[]) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, async (_event, ...args) => answer(...args))
      }
      // The window was open before its clock was set. What it asked then, for another day, does not count.
      const stray = (args: any[]) => args[0]?.startDate < '2026-11-01' || args[0]?.startDate > '2026-12-23'
      const noted = (name: string, answer: (...args: any[]) => unknown = () => true) =>
        mock(name, (...args) => { if (!stray(args)) x.calls.push([name, ...args]); return answer(...args) })
      // The test profile has no keychain, so every password would last only until the app quits.
      const calm = (name: string, answer: (event: any, change: any) => unknown) => {
        ipcMain.removeHandler(name)
        ipcMain.handle(name, async (event, change) => ({ ...await answer(event, change) as object, meetingsPasswordTemporary: false }))
      }
      const [read, write] = ['app:getPreferences', 'app:setPreferences'].map(name => (ipcMain as any)._invokeHandlers.get(name))
      calm('app:getPreferences', read)
      // The window writes its preferences back once it has read them. Until it is loaded again, that would undo what is stored below.
      calm('app:setPreferences', (event, change) => (x.storing && !change.meetingsPassword ? read(event) : write(event, change)))
      let user: string | null = 'dana.example'
      mock('hrs:getCredentials', () => ({ username: user, hasPassword: Boolean(user), passwordTemporary: false }))
      noted('hrs:setCredentials', (name: string) => { user = name })
      noted('hrs:clearCredentials', () => { user = null })
      mock('hrs:getEmployees', () => ({ source: 'none', hasEmployees: false, employees: [] }))
      mock('hrs:getReports', (from: string, to: string) => {
        const days = []
        for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 864e5) {
          const date = new Date(ms).toISOString().slice(0, 10), work = new Date(ms).getUTCDay() < 5
          days.push({
            date, isHoliday: false, minWorkLog: work ? 9 : 0,
            reports: work && date < '2026-12-23' ? [report] : []
          })
        }
        return { days, weekend: 'Fri-Sat', totalDays: days.length, totalHours: 0, totalHoursNeeded: 180, closed_date: '2026-10-31' }
      })
      mock('holidays:getIsraeli', () => [])
      mock('smart-log:status', () => x.ai)
      noted('smart-log:change', (action: string) => (x.ai = { ...x.ai, phase: action === 'disable' ? 'off' : action === 'cancel' ? 'paused' : 'ready' }))
      const status = () => ({
        configured: true, url: 'https://team.example.invalid', hasPublishableKey: true, email: x.signedIn ? 'dana@example.invalid' : null,
        profile: x.signedIn ? { id: 'e2e-manager', email: 'dana@example.invalid', employee_id: x.number, display_name: 'Dana Example', role: 'employee' } : null
      })
      mock('supabase:getStatus', status)
      noted('supabase:signIn', (_email: string, password: string) => {
        if (password !== 'an invented word') throw Error('Invalid login credentials')
        x.signedIn = true
      })
      noted('supabase:signUp', () => ({ needsConfirmation: true }))
      noted('supabase:signOut', () => { x.signedIn = false })
      mock('supabase:getWorkReports', () => [])
      mock('supabase:prepareReportSync', (...args: any[]) => { if (!stray(args)) x.tries++; if (x.away) throw Error(x.away); return 'snapshot' })
      noted('supabase:syncWorkReports', async (sent: any) => {
        if (x.hold) await new Promise<void>(done => x.held.push(done))
        return { synced: sent.rows.length }
      })
      mock('jira:getStatus', () => (x.jira
        ? { configured: true, hasCredentials: true, email: 'dana@example.invalid', baseUrl: 'https://jira.example.invalid', projectKey: 'VDA', projectKeys: ['VDA'], projectName: 'Demo' }
        : { configured: false, hasCredentials: false, email: null, baseUrl: '', projectKey: '', projectKeys: [], projectName: '' }))
      noted('jira:setCredentials', (_email: string, token: string) => {
        if (token !== 'an invented token') throw Error('Jira credentials are invalid (HTTP 401)')
        x.jira = true
      })
      const channels = ['orchid-ledger', 'retail-demo', 'northwind-core'].map((name, i) => ({ id: `C000000000${i}`, name, label: `#${name}` }))
      const slack = () => ({
        configured: true,
        mappings: Object.fromEntries(Object.entries(x.slack as Record<string, string>).map(([customerName, channelName]) =>
          [customerName, { customerName, channelName, channelId: channels.find(channel => channel.name === channelName)?.id, updatedAt: '2026-12-01T08:00:00.000Z' }]))
      })
      mock('slack:getStatus', slack)
      noted('slack:getChannels', () => channels)
      noted('slack:setMapping', (pair: any) => { x.slack = { ...x.slack, [pair.customerName]: pair.channelName }; return slack() })
      noted('slack:removeMapping', (customer: string) => { const { [customer]: _gone, ...rest } = x.slack; x.slack = rest; return slack() })
      mock('hrs:getWorkLogs', () => [
        { taskId: 101, taskName: 'Design sync', customerName: 'Acme Labs', projectName: 'Website revamp', projectInstance: 'Website revamp', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] },
        { taskId: 102, taskName: 'אפיון', customerName: 'סופרמרקט הדגמה', projectName: 'מערכת מלאי', projectInstance: 'מערכת מלאי', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] },
        { taskId: 103, taskName: 'Interviews', customerName: long, projectName: 'Data lake migration', projectInstance: 'Data lake migration', reporting_mode: 'FROM_TO', commentsRequired: true, isActiveTask: true, reports: [] }
      ])
      mock('meetings:run', () => { if (x.sync !== 'ok') throw Error(x.sync); return { month: '2026-12', count: 0, meetings: [] } })
      mock('app:getUpdateState', () => x.update)
      for (const name of ['app:checkForUpdates', 'app:downloadUpdate', 'app:installUpdate', 'app:openManualUpdateInstaller']) noted(name, () => x.update)
    }, { world: seed.world ?? {}, long: LONG, report: REPORT })
    await page.evaluate(async ({ hidden, pending, store }) => {
      for (const [key, value] of Object.entries(store)) localStorage.setItem(key, JSON.stringify(value))
      await window.hrs.setPreferences({ meetingsUsername: 'dana@example.invalid', meetingsPassword: 'test-placeholder', hiddenProjects: hidden, reminderEnabled: true })
      await window.hrs.setPendingReportSyncMonths(pending)
    }, { hidden: seed.hidden ?? [], pending: seed.pending ?? [], store: seed.store ?? {} })
    await page.reload()
    await app.evaluate(() => { (globalThis as any).fixture.storing = false })
    await page.evaluate(() => {
      window.confirm = () => { throw Error('Settings asks in its own place') }
      return window.hrs.setTrayPinned(true)
    })
    await expect(page.locator('.tray-month-label')).toHaveText('December 2026')
    await run({
      app, page,
      get: name => app.evaluate((_electron, name) => (globalThis as any).fixture[name], name),
      set: values => app.evaluate((_electron, values) => { Object.assign((globalThis as any).fixture, values) }, values)
    })
  } finally {
    await app.close()
    await fs.rm(dir, { force: true, recursive: true })
  }
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true })
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** A row that opens: its whole line is the button, and its first words are the name. */
const row = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} `) })
const inside = (page: Page, name: string) => page.getByRole('group', { name, exact: true })
const needsYou = (page: Page) => page.getByRole('region', { name: 'What needs you', exact: true })
const openRows = (page: Page) => page.locator('.set button[aria-expanded="true"]')
const calls = async (screen: Screen, name: string) => (await screen.get('calls') as unknown[][]).filter(call => call[0] === name).map(call => call.slice(1))
/** The days that were sent to the team data. */
const sentDays = async (screen: Screen) => (await calls(screen, 'supabase:syncWorkReports') as { startDate: string; endDate: string; coveredDates: string[] }[][]).map(([sent]) => sent)
/** At its start the app tries a waiting day three times by itself. After that it waits for a press. */
const givenUp = (screen: Screen) => expect.poll(() => screen.get('tries')).toBe(3)
const settings = async (page: Page) => {
  await tab(page, 'Settings').click()
  await expect(page.getByRole('region', { name: 'HRS Desktop', exact: true })).toBeVisible()
}
/** Nothing is cut, nothing is wider than the window, and the window needs no scrolling. */
const expectFit = async (page: Page) => {
  await expect.poll(() => page.locator('.set').evaluate(set => {
    const box = set.getBoundingClientRect()
    const scrolls = [...document.querySelectorAll('*')].filter(element => /auto|scroll/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight + 1)
    const outside = [...set.querySelectorAll('button, input, label, bdi, p')].filter(element => {
      const own = element.getBoundingClientRect()
      return own.width > 0 && (own.left < box.left - 1 || own.right > box.right + 1)
    })
    return { wide: document.documentElement.scrollWidth > innerWidth, scrolls: scrolls.length, outside: outside.length, below: box.bottom > innerHeight }
  })).toEqual({ wide: false, scrolls: 0, outside: 0, below: false })
}

test('in the usual state everything is closed, said in one line each, and nothing asks for attention', () => start(async screen => {
  const { page } = screen
  await page.waitForTimeout(500) // What the start itself asks for is over.
  const before = await screen.get('calls')
  await settings(page)
  const connections = page.getByRole('region', { name: 'Connections', exact: true })
  await expect(connections).toContainText('All connected')
  await expect(connections.getByRole('button')).toHaveText([
    'HRSdana.example', 'Team datadana@example.invalid', 'Calendardana@example.invalid', 'Jiradana@example.invalid', 'Slack2 customer channels'
  ])
  const app = page.getByRole('region', { name: 'HRS Desktop', exact: true })
  await expect(app).toContainText('1.0.31, up to date')
  await expect(press(page, 'Check now: updates')).toBeVisible()
  await expect(app.getByRole('switch', { name: /^Reminder/ })).toBeChecked()
  await expect(row(page, 'AI')).toHaveText('AIOn this computer')
  await expect(row(page, 'Projects')).toHaveText('Projects2 hidden')

  await expect(needsYou(page)).toHaveCount(0)
  await expect(openRows(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.set').locator('.tu-dot, .tu-bad, .is-bad, .tu-warn, .is-warn, .tu-go')).toHaveCount(0)
  await expectFit(page)
  expect(await page.evaluate(() => innerHeight)).toBeLessThan(620)
  // Opening the screen saves, sends and asks nothing.
  expect(await screen.get('calls')).toEqual(before)
}, { hidden: ['Website revamp', 'מערכת מלאי'] }))

test('one row is open at a time; what was typed stays, Escape closes it and the focus goes back', () => start(async ({ page }) => {
  await settings(page)
  for (const name of [...ACCOUNTS, 'Projects']) {
    await row(page, name).click()
    await expect(row(page, name)).toHaveAttribute('aria-expanded', 'true')
    await expect(openRows(page)).toHaveCount(1)
    // The button names what it opened.
    const id = await row(page, name).getAttribute('aria-controls')
    expect(await inside(page, name).getAttribute('id')).toBe(id)
  }

  await row(page, 'Calendar').click()
  const user = inside(page, 'Calendar').getByLabel('Microsoft user name', { exact: true }), password = inside(page, 'Calendar').getByLabel('Password', { exact: true })
  await expect(password).toHaveAttribute('placeholder', 'Saved')
  await expect(press(page, 'Save')).toBeDisabled()
  await user.fill('omer@example.invalid')
  await password.fill('half a pass')
  await page.keyboard.press('Escape')
  await expect(openRows(page)).toHaveCount(0)
  await expect(row(page, 'Calendar')).toBeFocused()
  await row(page, 'HRS').click()
  await inside(page, 'HRS').getByLabel('HRS user name', { exact: true }).fill('somebody.else')
  await row(page, 'Calendar').click()
  await expect(user).toHaveValue('omer@example.invalid')
  await expect(password).toHaveValue('half a pass')
  await expect(row(page, 'Calendar')).toContainText('dana@example.invalid')
  await row(page, 'HRS').click()
  await expect(inside(page, 'HRS').getByLabel('HRS user name', { exact: true })).toHaveValue('somebody.else')

  // A typed password can be looked at.
  await row(page, 'Calendar').click()
  await page.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password', exact: true }).click()
  await expect(password).toHaveAttribute('type', 'password')
}, { hidden: ['Website revamp'] }))

test('a day that did not reach the team data stands on top, is sent again by its press, and stays until Settings is left', () => start(async screen => {
  const { page, set } = screen
  await givenUp(screen)
  await settings(page)
  const matters = needsYou(page)
  const send = press(page, 'Send again: Sun 20 Dec, Not in team data yet')
  await expect(send).toBeVisible()
  await expect(send).toHaveClass(/tu-go/)
  await expect(page.getByRole('region', { name: 'Connections', exact: true })).toContainText('All connected')
  await expectFit(page)

  await send.click()
  await expect(matters.getByRole('alert')).toHaveText('There is no connection to the team data. Check your internet.')
  await expect(send).toBeEnabled()
  const before = (await sentDays(screen)).length

  await set({ away: '', hold: true })
  await send.click()
  const sending = press(page, 'Sending…: Sun 20 Dec, Not in team data yet')
  await expect(sending).toBeFocused()
  await expect(matters.getByRole('alert')).toHaveCount(0)
  await sending.click({ force: true })
  await expect.poll(async () => (await screen.get('held')).length).toBe(1)
  await screen.app.evaluate(() => { const { fixture } = globalThis as any; fixture.hold = false; fixture.held.forEach((done: () => void) => done()) })
  await expect(matters).toContainText('In the team data')
  await expect(matters.getByRole('status')).toHaveText('Copied')
  await expect(send).toHaveCount(0)
  // One press, one day, once.
  expect((await sentDays(screen)).slice(before).map(day => [day.startDate, day.endDate, day.coveredDates])).toEqual([['2026-12-20', '2026-12-20', ['2026-12-20']]])

  await tab(page, 'Log').click()
  await settings(page)
  await expect(needsYou(page)).toHaveCount(0)
}, { pending: [waits('2026-12-20')], world: { away: 'fetch failed' } }))

/** What stays on this computer when the answer of HRS got lost. */
async function unsure(date: string, before: (typeof REPORT)[], after: (typeof REPORT)[]) {
  const store = new Map<string, string>()
  const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) }
  await stageDay(storage as unknown as Storage, 'e2e', date, 'e2e-manager', before, after, {})
  return Object.fromEntries([...store].map(([key, value]) => [key, JSON.parse(value)]))
}
test('a day that HRS may have saved is looked up by itself: nothing is asked, and the team data gets it', async () => {
  const more = { ...REPORT, comment: 'Another hour', hours_HHMM: '01:00', from: '18:00', to: '19:00' }
  await start(async screen => {
    const { page } = screen
    await page.evaluate(() => { window.confirm = text => { (window as any).asked = text; return false } })
    await settings(page)
    await expect.poll(async () => [...new Set((await sentDays(screen)).map(day => day.startDate))].sort(), { timeout: 15_000 }).toEqual(['2026-12-21', '2026-12-22'])
    await expect(page.getByRole('button', { name: /Not sure HRS saved it$/ })).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).asked)).toBeUndefined()
  }, { store: { ...await unsure('2026-12-22', [REPORT], [REPORT, more]), ...await unsure('2026-12-21', [], [REPORT]) } })
})

// The report went to another task, and its worklog has to follow to VDA-147. Meanwhile the report itself was deleted in HRS.
const ACCOUNT = JSON.stringify(['https://jira.example.invalid', 'dana@example.invalid'])
const GONE = {
  owner: 'e2e-manager', date: '2026-12-17', issueKey: 'VDA-12', worklogId: '9001', seconds: 3600, comment: 'Not in HRS any more', expectedAccount: ACCOUNT,
  move: { issue: 'VDA-147', started: '2026-12-17T09:00:00', step: 'add', row: { taskId: 102, hours_HHMM: '01:00', comment: 'Not in HRS any more', from: '09:00', to: '10:00' } }
}
test('each row keeps its own reason, and a change that Jira never got waits until the user gives it up', () => start(async screen => {
  const { page, set } = screen
  await givenUp(screen)
  await settings(page)
  const matters = needsYou(page)
  const send = press(page, 'Send again: Sun 20 Dec, Not in team data yet')
  await send.click()
  await expect(matters.getByRole('alert')).toHaveText('There is no connection to the team data. Check your internet.')
  const change = press(page, 'Send again: Thu 17 Dec, VDA-147 not changed in Jira yet')
  await expect(change).toBeEnabled()
  await change.click()
  const leave = press(page, 'Leave Jira as it is: Thu 17 Dec, VDA-147 not changed in Jira yet')
  await expect(leave).toBeVisible()
  await expect(change).toBeEnabled()
  await expect(matters.getByRole('alert')).toHaveText([
    'This report is no longer in HRS, so nothing was added to Jira VDA-147. Leave Jira as it is', 'There is no connection to the team data. Check your internet.'
  ])
  await expect(matters.getByRole('status')).toHaveCount(0)
  await expectFit(page)

  // The other day arrives. What was said about the change for Jira stays true, also when Settings is opened again.
  await set({ away: '' })
  await send.click()
  await expect(matters.getByRole('status')).toHaveText('Copied')
  await expect(matters.getByRole('alert')).toHaveCount(1)
  await tab(page, 'Log').click()
  await settings(page)
  await expect(leave).toHaveCount(0)
  await change.press('Enter')
  await leave.press('Enter')
  await expect(matters).toContainText('Jira stays as it is')
  await expect(matters.getByRole('alert')).toHaveCount(0)
  await expect(change).toHaveCount(0)
  await tab(page, 'Log').click()
  await settings(page)
  await expect(needsYou(page)).toHaveCount(0)
}, {
  pending: [waits('2026-12-20')], world: { away: 'fetch failed' },
  store: { [`hrs.jira-edit.v1:e2e-manager:${JSON.stringify([ACCOUNT, 'VDA-12', '9001'])}`]: GONE }
}))

test('more than four days: four of them, the oldest first, and the rest on request', () => start(async ({ page }) => {
  await settings(page)
  const sends = needsYou(page).getByRole('button', { name: /^Send again: / })
  await expect(sends).toHaveCount(4)
  await expect(sends.first()).toHaveAccessibleName('Send again: Mon 14 Dec, Not in team data yet')
  await expect(needsYou(page).locator('.tu-go')).toHaveCount(1)
  await expectFit(page)
  await press(page, 'Show all 6: days').click()
  await expect(sends).toHaveCount(6)
  await expect(sends.nth(4)).toBeVisible()
}, { pending: ['14', '15', '16', '17', '20', '21'].map(day => waits(`2026-12-${day}`)), world: { away: 'fetch failed' } }))

test('a password that Microsoft rejected is typed on top, without opening anything', () => start(async screen => {
  const { page } = screen
  await press(page, 'Sync Meetings').click()
  await press(page, 'Open Settings').click()
  const matters = needsYou(page)
  await expect(row(page, 'Calendar')).toContainText('Password rejected')
  await expect(page.getByRole('region', { name: 'Other connections', exact: true }).getByRole('button')).toHaveCount(4)
  await expect(openRows(page)).toHaveCount(0)
  const field = page.getByLabel('New password', { exact: true })
  await expect(field).toBeFocused()
  await field.fill('another invented word')
  await page.keyboard.press('Enter')
  await expect(matters.getByRole('status')).toHaveText('Saved')
  await expect(row(page, 'Calendar')).toContainText('dana@example.invalid')
  expect(await page.evaluate(async () => { const { meetingsUsername, meetingsHasPassword } = await window.hrs.getPreferences(); return [meetingsUsername, meetingsHasPassword] })).toEqual(['dana@example.invalid', true])
  // It is only known to be right after the next sync, so nothing here says that it works.
  await expect(field).toHaveAttribute('placeholder', 'Checked at the next sync')
  await expect(matters).not.toContainText(/works|connected/i)
  // Log does not go on saying that Microsoft refused the one before. When the new one is refused too, both say so.
  await tab(page, 'Log').click()
  const refusal = page.getByRole('region', { name: 'Meeting sync', exact: true })
  await expect(press(page, 'Sync Meetings')).toBeVisible()
  await expect(refusal).toHaveCount(0)
  await press(page, 'Sync Meetings').click()
  await expect(refusal).toContainText('Microsoft did not accept the saved user name or password.')
  await press(page, 'Open Settings').click()
  await expect(row(page, 'Calendar')).toContainText('Password rejected')
}, { world: { sync: REJECTED } }))

test('another Microsoft user, or nobody, leaves no browser of the last one on the computer', () => start(async ({ app, page }) => {
  const data = await app.evaluate(({ app }) => app.getPath('userData'))
  const browsers = async () => (await fs.readdir(data)).filter(name => name.startsWith('meetings-chrome-profile'))
  const save = async (user: string) => {
    await inside(page, 'Calendar').getByLabel('Microsoft user name', { exact: true }).fill(user)
    await inside(page, 'Calendar').getByLabel('Password', { exact: true }).fill('an invented word')
    await press(page, 'Save').click()
    await expect(inside(page, 'Calendar').getByLabel('Password', { exact: true })).toHaveValue('')
  }
  await fs.mkdir(path.join(data, 'meetings-chrome-profile'))
  await settings(page)
  await row(page, 'Calendar').click()
  // A new password for the same user keeps the sign-in.
  await save('dana@example.invalid')
  expect(await browsers()).toEqual(['meetings-chrome-profile'])
  await save('noam@example.invalid')
  await expect.poll(browsers).toEqual([])
  await fs.mkdir(path.join(data, 'meetings-chrome-profile'))
  await press(page, 'Disconnect: calendar').click()
  await expect.poll(browsers).toEqual([])
}))

test('a press on another screen opens the row it needs, with the focus in its first field', () => start(async screen => {
  const { page } = screen
  await tab(page, 'Sprint').click()
  const link = press(page, 'Open Settings')
  await expect(page.getByText(/Connect Jira to manage sprints|Sprint needs Jira/)).toBeVisible()
  test.skip(!await link.count(), 'The Sprint screen has no way to Settings yet')
  await link.click()
  await expect(row(page, 'Jira')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByLabel('Jira e-mail', { exact: true })).toBeFocused()
  // The next visit without a link starts closed.
  await tab(page, 'Log').click()
  await settings(page)
  await expect(openRows(page)).toHaveCount(0)
}, { world: { jira: false } }))

test('an account without an employee number says what is missing, and Refresh shows the answer in its place', () => start(async screen => {
  const { page, set } = screen
  await settings(page)
  await expect(row(page, 'Team data')).toContainText('No employee number yet')
  await expect(needsYou(page)).toContainText('Your hours are not copied until an administrator links your account.')
  const refresh = press(page, 'Refresh: team data')
  await refresh.click()
  await expect(refresh).toBeEnabled()
  await expect(row(page, 'Team data')).toContainText('No employee number yet')
  await set({ number: 17 })
  await refresh.click()
  await expect(needsYou(page)).toContainText('Employee number 17')
  await expect(needsYou(page).getByRole('status').filter({ hasText: 'Connected' })).toBeVisible()
  await expect(row(page, 'Team data')).toContainText('dana@example.invalid')
}, { world: { number: null } }))

test('signing in to the team data: the wrong password is said plainly, a new account waits for its link', () => start(async screen => {
  const { page } = screen
  await settings(page)
  await expect(row(page, 'Team data')).toHaveText('Team dataShared projectsConnect')
  await expect(page.getByRole('region', { name: 'Connections', exact: true })).toContainText('4 of 5 connected')
  await row(page, 'Team data').click()
  const form = inside(page, 'Team data')
  await expect(form.getByRole('button', { name: 'Sign in', exact: true })).toBeDisabled()
  await form.getByLabel('Supabase e-mail', { exact: true }).fill('dana@example.invalid')
  await form.getByLabel('Password', { exact: true }).fill('not the right one')
  await page.keyboard.press('Enter')
  await expect(form.getByRole('alert')).toHaveText('The e-mail or the password is not right.')
  await form.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(form.getByRole('status')).toContainText('Open the link we sent to dana@example.invalid on this computer, while HRS Desktop is running.')
  await expect(form.getByRole('button', { name: 'Send it again', exact: true })).toBeEnabled()
  await form.getByLabel('Password', { exact: true }).fill('an invented word')
  await form.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(form.getByRole('status')).toHaveText('Employee number 1')
  await expect(page.getByRole('region', { name: 'Connections', exact: true })).toContainText('All connected')
}, { world: { signedIn: false } }))

test('a whole month is copied again only after a yes in its own place', () => start(async screen => {
  const { page } = screen
  await settings(page)
  await row(page, 'Team data').click()
  const team = inside(page, 'Team data')
  const copies = () => sentDays(screen)
  await press(page, 'Copy: Wed 23 Dec').click()
  await expect(team).toContainText('No reports to copy')
  expect((await copies()).map(sent => [sent.startDate, sent.endDate])).toEqual([['2026-12-23', '2026-12-23']])

  await press(page, 'Earlier month').click()
  await expect(team).toContainText('November 2026')
  await press(page, 'Copy…: November 2026').click()
  const question = team.getByRole('group', { name: 'Copy all of November 2026 again?', exact: true })
  await expect(question).toContainText('If old employee numbers are still under review, cancel and copy only the day.')
  await question.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(question).toHaveCount(0)
  await expect(press(page, 'Copy…: November 2026')).toBeFocused()
  expect(await copies()).toHaveLength(1)
  await press(page, 'Copy…: November 2026').click()
  await page.keyboard.press('Escape')
  await expect(question).toHaveCount(0)
  await expect(row(page, 'Team data')).toHaveAttribute('aria-expanded', 'true')
  expect(await copies()).toHaveLength(1)

  await press(page, 'Copy…: November 2026').click()
  await question.getByRole('button', { name: 'Copy November', exact: true }).click()
  await expect(team).toContainText('22 reports copied')
  expect((await copies()).map(sent => [sent.startDate, sent.endDate]).slice(1)).toEqual([['2026-11-01', '2026-11-30']])
}))

test('the four themes are one group: the arrow keys change the look at once, and it is remembered', () => start(async ({ page }) => {
  await settings(page)
  const themes = page.getByRole('radiogroup', { name: 'Theme', exact: true })
  await expect(themes.getByRole('radio')).toHaveCount(4)
  await themes.getByRole('radio', { name: 'Dark', exact: true }).focus()
  const mode = () => page.evaluate(() => [document.documentElement.getAttribute('data-theme-mode'), localStorage.getItem('hrs-theme-mode')])
  for (const [name, value] of [['OLED Black', 'oled'], ['Black&White', 'liquid'], ['H4C37', 'h4c37'], ['Dark', 'dark']]) {
    await page.keyboard.press('ArrowRight')
    await expect(themes.getByRole('radio', { name, exact: true })).toBeFocused()
    await expect(themes.getByRole('radio', { name, exact: true })).toBeChecked()
    await expect.poll(mode).toEqual([value, value])
    await expectFit(page)
  }
  // One stop for the Tab key, then the next row.
  await page.keyboard.press('Tab')
  await expect(page.getByRole('switch', { name: /^Reminder/ })).toBeFocused()
  await page.keyboard.press('Space')
  await expect.poll(() => page.evaluate(async () => (await window.hrs.getPreferences()).reminderEnabled)).toBe(false)
}))

test('an update stands on top with what is new, and every step has its own press', () => start(async screen => {
  const { page, app } = screen
  const send = (state: object) => app.evaluate(({ BrowserWindow }, state) => {
    ;(globalThis as any).fixture.update = state
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('app:updateState', state)
  }, { version: '1.0.32', currentVersion: '1.0.31', releaseDate: '2026-12-22T10:00:00.000Z', changelog: NEWS, message: '', ...state })
  await settings(page)
  const version = page.getByRole('region', { name: 'HRS Desktop', exact: true })
  await press(page, 'Check now: updates').click()
  await expect.poll(async () => (await calls(screen, 'app:checkForUpdates')).length).toBe(1)
  await send({ state: 'idle', version: undefined, changelog: undefined, message: 'This build is newer than the latest published release (v1.0.22).' })
  await expect(version).toContainText('1.0.31, up to date')

  await send({ state: 'available' })
  const top = needsYou(page)
  await expect(top).toContainText('Update1.0.32Tue 22 Dec')
  await expect(top.getByRole('list', { name: 'What is new' }).getByRole('listitem')).toHaveText(NEWS)
  await expect(version).toContainText('1.0.31')
  await expect(version).not.toContainText('up to date')
  await expectFit(page)
  // The app asks again by itself every few hours. What was found stays.
  await send({ state: 'checking' })
  await expect(top).toContainText('Update1.0.32')
  await expect(top.getByRole('list', { name: 'What is new' }).getByRole('listitem')).toHaveText(NEWS)
  await page.getByRole('tab', { name: 'Log', exact: true }).click()
  await expect(page.locator('.tray-update-note')).toHaveText('Update available')
  await settings(page)
  await send({ state: 'available' })
  await press(page, 'Download: update').click()
  await expect.poll(async () => (await calls(screen, 'app:downloadUpdate')).length).toBe(1)

  await send({ state: 'downloading', percent: 41.6 })
  await expect(top.getByRole('progressbar', { name: 'Update download' })).toHaveAttribute('aria-valuenow', '42')
  await expect(top.getByRole('button')).toHaveCount(0)

  await send({ state: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' })
  await expect(top).toContainText('1.0.32 was not downloaded')
  await expect(top).toContainText('There is no connection to the download page. Check your internet.')
  await press(page, 'Try again: update').click()
  await expect.poll(async () => (await calls(screen, 'app:checkForUpdates')).length).toBe(2)

  await send({ state: 'available', manualInstallRequired: true })
  await expect(top).toContainText('This Mac needs the full installer.')
  await press(page, 'Open download: update').click()
  await expect.poll(async () => (await calls(screen, 'app:openManualUpdateInstaller')).length).toBe(1)

  await send({ state: 'ready' })
  await press(page, 'Restart and install: update').click()
  await expect.poll(async () => (await calls(screen, 'app:installUpdate')).length).toBe(1)
}))

test('hidden projects are shown again in place, one by one or all, and the focus stays there', () => start(async ({ page }) => {
  await settings(page)
  const hidden = () => page.evaluate(async () => (await window.hrs.getPreferences()).hiddenProjects)
  await row(page, 'Projects').click()
  const list = inside(page, 'Projects')
  await expect(list.getByRole('listitem')).toHaveCount(3)
  await expect(list.getByRole('listitem').filter({ hasText: 'מערכת מלאי' })).toContainText('סופרמרקט הדגמה / מערכת מלאי')
  // A long pair is shortened, each name on its own, and is whole in the title.
  const long = list.getByRole('listitem').filter({ hasText: 'Data lake migration' })
  await expect(long.locator('.set-names')).toHaveAttribute('title', `${LONG} / Data lake migration`)
  await expectFit(page)

  await press(page, 'Show: מערכת מלאי').click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await expect(row(page, 'Projects')).toContainText('2 hidden')
  await expect.poll(hidden).toEqual(['Website revamp', 'Data lake migration'])
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-row="projects"]')))).toBe(true)

  await press(page, 'Unhide all: hidden projects').click()
  await expect(page.locator('.set')).toContainText('None hidden')
  await expect(row(page, 'Projects')).toHaveCount(0)
  await expect.poll(hidden).toEqual([])
}, { hidden: ['Website revamp', 'מערכת מלאי', 'Data lake migration'] }))

test('customer channels: add one with the keyboard, remove one, and the row counts them', () => start(async screen => {
  const { page } = screen
  await settings(page)
  await row(page, 'Slack').click()
  const slack = inside(page, 'Slack')
  const add = press(page, 'Add: customer channel')
  await expect(add).toBeDisabled()
  // The channels are read on request, as before.
  await slack.getByLabel('Channel', { exact: true }).click()
  await expect(page.getByText('Press Refresh channels first', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(row(page, 'Slack')).toHaveAttribute('aria-expanded', 'true')
  await press(page, 'Refresh channels').click()
  await expect(slack.getByRole('status')).toHaveText('3 channels')
  await slack.getByLabel('Customer', { exact: true }).click()
  await page.keyboard.type('acme')
  await page.getByRole('option', { name: 'Acme Labs', exact: true }).click()
  await slack.getByLabel('Channel', { exact: true }).click()
  await page.getByRole('option', { name: '#northwind-core', exact: true }).click()
  await add.click()
  await expect(row(page, 'Slack')).toContainText('3 customer channels')
  expect(await calls(screen, 'slack:setMapping')).toEqual([[{ customerName: 'Acme Labs', channelId: 'C0000000002', channelName: 'northwind-core' }]])
  // The line is ready for the next pair.
  await expect(slack.getByLabel('Customer', { exact: true })).toHaveValue('')
  await expect(slack.getByLabel('Channel', { exact: true })).toHaveValue('')
  await expect(add).toBeDisabled()

  await press(page, 'Remove: סופרמרקט הדגמה').click()
  await expect(row(page, 'Slack')).toContainText('2 customer channels')
  expect(await calls(screen, 'slack:removeMapping')).toEqual([['סופרמרקט הדגמה']])
  await expect(row(page, 'Slack')).toHaveAttribute('aria-expanded', 'true')
}))

test('Jira: a token that is not accepted is said above the button, and the right one connects', () => start(async screen => {
  const { page } = screen
  await settings(page)
  await expect(row(page, 'Jira')).toHaveText('JiraSprint boardConnect')
  await row(page, 'Jira').click()
  const jira = inside(page, 'Jira')
  await expect(jira).toContainText('Create an API token (not the one with scopes)')
  await jira.getByLabel('Jira e-mail', { exact: true }).fill('dana@example.invalid')
  await jira.getByLabel('API token', { exact: true }).fill('wrong')
  await press(page, 'Connect: Jira').click()
  await expect(jira.getByRole('alert')).toHaveText('Jira did not accept this e-mail and token. Check the e-mail or create a new token.')
  await jira.getByLabel('API token', { exact: true }).fill('an invented token')
  await page.keyboard.press('Enter')
  await expect(row(page, 'Jira')).toContainText('dana@example.invalid')
  await expect(jira.getByRole('alert')).toHaveCount(0)
  expect(await calls(screen, 'jira:setCredentials')).toEqual([['dana@example.invalid', 'wrong'], ['dana@example.invalid', 'an invented token']])
}, { world: { jira: false } }))

test('an account that was not disconnected says why, and the next press disconnects it', () => start(async ({ page, app }) => {
  await app.evaluate(({ ipcMain }) => {
    for (const name of ['supabase:signOut', 'jira:clearCredentials', 'slack:clear']) {
      const answer = (ipcMain as any)._invokeHandlers.get(name)
      let tried = false
      ipcMain.removeHandler(name)
      ipcMain.handle(name, event => {
        if (tried) return answer(event)
        tried = true
        throw Error('There is no connection. It is not known whether this was done.')
      })
    }
  })
  await settings(page)
  for (const [name, word, service] of [['Team data', 'Sign out: team data', 'the team data'], ['Jira', 'Disconnect: Jira', 'Jira'], ['Slack', 'Disconnect: Slack', 'Slack']]) {
    await row(page, name).click()
    await press(page, word).click()
    await expect(inside(page, name).getByRole('alert')).toHaveText(`There is no connection to ${service}. Check your internet.`)
    await press(page, word).click()
    await expect(press(page, word)).toHaveCount(0)
    await expect(inside(page, name).getByRole('alert')).toHaveCount(0)
  }
}))

// The phone version shows the same accounts (src/web).
const phone = async (page: Page, name: string) => {
  await onPhone(page, 375, 812)
  await tab(page, 'Settings').click()
  await row(page, name).click()
  return inside(page, name)
}
/** Another app is in front, or this one again. */
const hide = (page: Page, hidden: boolean) => page.evaluate(hidden => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden)

phoneTest('on a phone the fields suit its keyboard, a token is no password for it, and the token page is a link', () => start(async ({ page, app }) => {
  await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('slack:getStatus'); ipcMain.handle('slack:getStatus', () => ({ configured: false, mappings: {} })) })
  const how = (input: Locator) => input.evaluate((el: HTMLInputElement) => {
    const look = getComputedStyle(el)
    return [el.type, el.inputMode, el.autocomplete, el.autocapitalize, el.getAttribute('autocorrect'), look.fontSize, look.getPropertyValue('-webkit-text-security')].join(' ')
  })
  const link = (words: Locator) => words.evaluate((el: HTMLAnchorElement) => [el.href, el.target, el.rel].join(' '))

  const team = await phone(page, 'Team data')
  expect(await how(team.getByLabel('Supabase e-mail', { exact: true }))).toBe('text email username none off 16px none')
  expect(await how(team.getByLabel('Password', { exact: true }))).toBe('password  current-password none off 16px disc')
  await team.getByLabel('Supabase e-mail', { exact: true }).fill('dana@example.invalid')
  await team.getByLabel('Password', { exact: true }).fill('an invented word')
  await team.getByRole('button', { name: 'Create account', exact: true }).click()
  // The link of that mail leads to an address of the computer, so on the phone its page does not open.
  await expect(team.getByRole('status')).toHaveText('Open the link we sent to dana@example.invalid. An error page there is normal. Then sign in here. Send it again')

  await row(page, 'Jira').click()
  const jira = inside(page, 'Jira'), token = jira.getByLabel('API token', { exact: true })
  expect(await how(jira.getByLabel('Jira e-mail', { exact: true }))).toBe('text email email none off 16px none')
  expect(await how(token)).toBe('text  off none off 16px disc')
  await token.fill('  an-invented-token\t')
  await expect(token).toHaveValue('an-invented-token')
  await press(page, 'Show api token').click()
  expect(await how(token)).toBe('text  off none off 16px none')
  expect(await link(jira.getByRole('link', { name: 'Open the token page', exact: true }))).toBe('https://id.atlassian.com/manage-profile/security/api-tokens _blank noreferrer')
  await expect(jira.getByRole('button', { name: /address of the token page/ })).toHaveCount(0)

  await row(page, 'Slack').click()
  const slack = inside(page, 'Slack')
  expect(await how(slack.getByLabel('Slack bot token', { exact: true }))).toBe('text  off none off 16px disc')
  expect(await link(slack.getByRole('link', { name: 'Open your Slack apps', exact: true }))).toBe('https://api.slack.com/apps _blank noreferrer')
}, { world: { jira: false, signedIn: false } }))

phoneTest('on a phone the account that was being connected is still open when the page comes back, and what another device connected is there', () => start(async screen => {
  const { page } = screen
  const jira = await phone(page, 'Jira'), mail = jira.getByLabel('Jira e-mail', { exact: true }), token = jira.getByLabel('API token', { exact: true })
  await mail.fill('dana@example.invalid')
  await token.fill('half of an invented token')
  // The person fetches the token, and the phone throws the page away. A secret is never put aside.
  await hide(page, true)
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toMatch(/half|token/)
  await page.reload()
  await expect(tab(page, 'Settings')).toHaveAttribute('aria-selected', 'true')
  await expect(row(page, 'Jira')).toHaveAttribute('aria-expanded', 'true')
  await expect(mail).toHaveValue('dana@example.invalid')
  await expect(token).toHaveValue('')

  await screen.set({ jira: true, signedIn: true })
  await hide(page, true)
  await hide(page, false)
  await expect(row(page, 'Jira')).toHaveText('Jiradana@example.invalid')
  await expect(row(page, 'Team data')).toHaveText('Team datadana@example.invalid')
  // Connected, there is nothing to come back to.
  await hide(page, true)
  await page.reload()
  await expect(tab(page, 'Log')).toHaveAttribute('aria-selected', 'true')
}, { world: { jira: false, signedIn: false } }))

phoneTest('on a phone the channels of Slack are read when their list is opened', () => start(async screen => {
  const { page } = screen
  const slack = await phone(page, 'Slack'), asked = (await calls(screen, 'slack:getChannels')).length
  await slack.getByLabel('Channel', { exact: true }).click()
  await page.getByRole('option', { name: '#northwind-core', exact: true }).click()
  await slack.getByLabel('Channel', { exact: true }).click()
  await expect(page.getByRole('option')).toHaveCount(3)
  expect((await calls(screen, 'slack:getChannels')).length).toBe(asked + 1)
}))

test('the model on this computer is a line of the row "AI": one download, then it can be turned off', () => start(async screen => {
  const { page } = screen
  await settings(page)
  await expect(row(page, 'AI')).toHaveText('AINot connected')
  await row(page, 'AI').click()
  await expect(inside(page, 'AI')).toContainText('On this computer2.5 GB')
  await press(page, 'Download: the model on this computer').click()
  await expect(row(page, 'AI')).toHaveText('AIOn this computer')
  await press(page, 'Turn off: the model on this computer').click()
  await expect(row(page, 'AI')).toHaveText('AINot connected')
  expect(await calls(screen, 'smart-log:change')).toEqual([['download'], ['disable']])
}, { world: { ai: { phase: 'missing', notice: false, engineBytes: 0 } } }))
