import { expect, test, type Page } from '@playwright/test'
import dayjs from 'dayjs'
import { pauseAfter } from '../../src/teamConnection'
import { failed } from '../../src/plainWords'
import { notInTeamData } from '../../src/settingsWords'
import { profileForReportSync, requiresEmployeeAction, TEAM_DATA_AWAY } from '../../src/reportProfile'
import { DANA, NOAM, TASK, makeClock, makeTeam, startTeamData, storedSignIn } from './team-server'
import { days, lastMonth, pickDay, preview, row, run, smart, tab, type Ctx } from './saving-app'
import { withTeam } from './team-app'

// The connection to the team data: a server that does not answer is no sign-out, the app asks again by itself, and hours
// that were logged meanwhile reach the shared task. The first half drives the real main process code against an invented
// server; the second half is the window. All names are invented.

const START = '2026-12-27T08:00:00Z'
const json = (status: number, code: string) => () =>
  new Response(JSON.stringify({ code, message: 'Invented answer' }), { status, headers: { 'content-type': 'application/json', 'x-supabase-api-version': '2024-01-01' } })
const page = (status: number) => () => new Response('<!DOCTYPE html><html><body>gateway</body></html>', { status, headers: { 'content-type': 'text/html' } })
const PASSES = {
  'no network': 'offline', 'no answer at all': 'silent', 'an answer that stops in the middle': 'stuck', 'too many requests': json(429, 'over_request_rate_limit'), 'an error of the server': json(500, 'unexpected_failure'),
  'a page of the gateway': page(502), 'the page of a hotel': page(403), 'a page instead of the answer': page(200)
} as const
const connected = { email: DANA.email, profile: { id: DANA.id, employee_id: 44, role: 'employee' } }

for (const [name, trouble] of Object.entries(PASSES)) {
  test(`a start with ${name} keeps the sign-in and connects later`, async () => {
    for (const age of [0, 4000]) {
      const clock = makeClock(START), team = makeTeam(clock)
      const { computer } = await startTeamData(team, clock, { account: DANA })
      await clock.pass(age)
      team.trouble = trouble
      const app = await startTeamData(team, clock, { computer })
      const first = await app.wait('supabase:getStatus')
      expect(first.value, name).toMatchObject({ email: DANA.email, away: { tasks: [] } })
      expect(first.seconds).toBeLessThanOrEqual(5)
      // Nobody can sync, and nobody is told to sign in.
      const refused = await profileForReportSync({ getSupabaseStatus: async () => first.value }).catch(error => error.message)
      expect(refused).toBe(TEAM_DATA_AWAY)
      expect(requiresEmployeeAction(refused)).toBe(false)
      await clock.pass(180)
      expect(storedSignIn(app.computer)).not.toBeNull()
      team.trouble = null
      await clock.pass(60)
      expect((await app.wait('supabase:getStatus')).value).toMatchObject(connected)
      expect((await app.wait('supabase:getStatus')).value).not.toHaveProperty('away')
    }
  })
  test(`${name} at the hourly renewal does not sign out`, async () => {
    const clock = makeClock(START), team = makeTeam(clock)
    const app = await startTeamData(team, clock, { account: DANA })
    await app.wait('supabase:getStatus')
    await clock.pass(3480)
    team.trouble = trouble
    await clock.pass(40)
    expect(storedSignIn(app.computer)).not.toBeNull()
    team.trouble = null
    await clock.pass(120)
    expect((await app.wait('supabase:getStatus')).value).toMatchObject(connected)
    // The renewed sign-in is the stored one, so the next start works too.
    const next = await startTeamData(team, clock, { computer: app.computer })
    expect((await next.wait('supabase:getStatus')).value).toMatchObject(connected)
  })
}

test('only a refused sign-in is a sign-out, and it is not tried for ever', async () => {
  for (const running of [false, true]) {
    const clock = makeClock(START), team = makeTeam(clock)
    const app = await startTeamData(team, clock, { account: DANA })
    if (running) await app.wait('supabase:getStatus')
    team.end(DANA)
    await clock.pass(running ? 3700 : 0)
    team.calls.length = 0
    const status = (await app.wait('supabase:getStatus')).value
    expect(status).toMatchObject({ email: null, profile: null })
    expect(status).not.toHaveProperty('away')
    const asked = team.calls.length
    await clock.pass(3600)
    await app.wait('supabase:getStatus')
    expect(asked).toBeLessThan(5)
    expect(team.calls).toHaveLength(asked)
  }
})

test('a server in trouble is not asked all the time', async () => {
  const clock = makeClock(START), team = makeTeam(clock)
  const { computer } = await startTeamData(team, clock, { account: DANA })
  await clock.pass(4000)
  team.trouble = json(429, 'over_request_rate_limit')
  const app = await startTeamData(team, clock, { computer })
  const renewals = () => team.calls.filter(call => call.includes('grant_type=refresh_token')).length
  // Every screen asks every few seconds. The server hears of it about once in two minutes.
  for (let second = 0; second < 600; second += 5) {
    void app.ask('supabase:getStatus').catch(() => {})
    void app.ask('supabase:getSharedFictiveTasks').catch(() => {})
    await clock.pass(5)
  }
  expect(renewals()).toBeGreaterThan(3)
  expect(renewals()).toBeLessThanOrEqual(10)
  // A press on "Try again" does not wait for the pause.
  team.trouble = null
  await clock.pass(60)
  expect((await app.wait('supabase:getStatus', true)).value).toMatchObject(connected)
  expect([0, 1, 2, 3, 4, 5, 99].map(times => pauseAfter(times) / 60_000)).toEqual([1, 2, 4, 8, 15, 15, 15])
})

test('without an answer the last shared tasks are there, for the same person only and never as a manager', async () => {
  const clock = makeClock(START), team = makeTeam(clock)
  team.budgets = [{ scope_key: JSON.stringify(['acme labs', 'website revamp']), customer: 'Acme Labs', project: 'Website revamp', capped_seconds: 36000, created_by: NOAM.id, updated_by: NOAM.id, created_at: TASK.created_at, updated_at: TASK.updated_at }]
  const first = await startTeamData(team, clock, { account: NOAM })
  expect((await first.wait('supabase:getStatus')).value.profile.role).toBe('manager')
  await first.wait('supabase:getSharedFictiveTasks')

  team.trouble = 'offline'
  const again = await startTeamData(team, clock, { computer: first.computer })
  const away = (await again.wait('supabase:getStatus')).value
  expect(away).toMatchObject({ email: NOAM.email, profile: { id: NOAM.id, employee_id: 45, role: 'employee' } })
  expect(away.away.tasks).toMatchObject([{ id: TASK.id, name: 'Launch page', hrsTaskIds: ['101'], projectCappedHours: 10 }])
  // Somebody else is signed in to HRS.
  again.hrsLogin(DANA.email)
  expect((await again.wait('supabase:getStatus')).value).toMatchObject({ email: null, profile: null, otherAccount: true, away: { tasks: [] } })

  // Another person signs in on this computer, and the server is away before it has said anything about her.
  team.trouble = null
  const other = await startTeamData(team, clock, { computer: first.computer, account: DANA })
  team.trouble = 'offline'
  expect((await other.wait('supabase:getStatus')).value).toMatchObject({ email: DANA.email, profile: { id: DANA.id, employee_id: null, role: 'employee' }, away: { tasks: [] } })
  expect(JSON.stringify(first.computer.files)).toContain('Launch page')
  await other.wait('supabase:signOut')
  expect(JSON.stringify(first.computer.files)).not.toContain('Launch page')
})

test('sign out ends this computer only, also while the server does not answer', async () => {
  for (const trouble of [null, 'offline', 'silent', page(502)] as const) {
    const clock = makeClock(START), team = makeTeam(clock)
    const here = await startTeamData(team, clock, { account: NOAM }), there = await startTeamData(team, clock, { account: NOAM })
    await here.wait('supabase:getStatus')
    await there.wait('supabase:getStatus')
    team.trouble = trouble
    team.calls.length = 0
    const out = await here.wait('supabase:signOut')
    expect(out).toMatchObject({ value: true })
    expect(out.seconds).toBeLessThanOrEqual(5)
    expect(team.calls).toEqual(['POST /auth/v1/logout?scope=local'])
    expect(storedSignIn(here.computer)).toBeNull()
    team.trouble = null
    await clock.pass(3700)
    expect((await here.wait('supabase:getStatus')).value).toMatchObject({ email: null, profile: null })
    expect(storedSignIn(here.computer)).toBeNull()
    expect((await there.wait('supabase:getStatus')).value).toMatchObject({ email: NOAM.email })
    expect(storedSignIn(there.computer)).not.toBeNull()
    // Signing in again works at once.
    expect((await here.wait('supabase:signIn', NOAM.email, NOAM.password)).value).toMatchObject({ email: NOAM.email })
    expect((await here.wait('supabase:getStatus')).value).toMatchObject({ email: NOAM.email })
    expect(storedSignIn(here.computer)).not.toBeNull()
  }
})

test('a sign-out while the start is still being tried stays a sign-out', async () => {
  const clock = makeClock(START), team = makeTeam(clock)
  const { computer } = await startTeamData(team, clock, { account: DANA })
  await clock.pass(4000)
  team.trouble = 'offline'
  const app = await startTeamData(team, clock, { computer })
  expect((await app.wait('supabase:getStatus')).value.away.trying).toBe(true)
  await app.wait('supabase:signOut')
  team.trouble = null
  await clock.pass(3700)
  expect(storedSignIn(computer)).toBeNull()
  expect((await app.wait('supabase:getStatus')).value).toMatchObject({ email: null })
})

test('a screen that asks while somebody signs out does not sign in again from what is still stored', async () => {
  const clock = makeClock(START), team = makeTeam(clock)
  const app = await startTeamData(team, clock, { account: DANA })
  await app.wait('supabase:getStatus')
  app.computer.deleting = 2
  // The answer to one screen comes only after the sign-out.
  let answer = () => {}
  const late = new Promise<void>(done => { answer = done })
  const tasks = async () => { await late; return new Response(JSON.stringify([TASK]), { headers: { 'content-type': 'application/json' } }) }
  team.trouble = call => call.includes('/logout') ? 'offline' : call.includes('/shared_fictive_tasks') ? tasks : null
  const reading = app.ask('supabase:getSharedFictiveTasks')
  await clock.settle()
  const out = app.ask('supabase:signOut')
  await clock.settle()
  const asked = app.ask('supabase:getStatus')
  answer()
  await clock.pass(20)
  await Promise.all([out, reading])
  // Nothing of the team stays on this computer.
  expect(JSON.stringify(app.computer.files)).not.toContain('Launch page')
  expect(await asked).toMatchObject({ email: null, profile: null })
  await clock.pass(3700)
  expect((await app.wait('supabase:getStatus')).value).toMatchObject({ email: null, profile: null })
  expect(storedSignIn(app.computer)).toBeNull()
})

test('an answer that is no answer becomes one plain sentence', async () => {
  for (const [name, trouble] of Object.entries(PASSES)) {
    // Everything, or only the data while the sign-in is answered.
    for (const part of ['/v1/', '/rest/v1/']) {
      const clock = makeClock(START), team = makeTeam(clock)
      const app = await startTeamData(team, clock, { account: NOAM })
      await app.wait('supabase:getStatus')
      team.trouble = call => call.includes(part) ? trouble : null
      const { error, seconds } = await app.wait('supabase:getWorkReports', '2026-12-01', '2026-12-31')
      expect(failed('The projects could not be loaded.', error), name).toBe(`The projects could not be loaded. ${TEAM_DATA_AWAY}`)
      expect(notInTeamData(error ?? '')).toBe('Not in the team data yet. The team data does not answer. It is copied by itself later.')
      expect(seconds).toBeLessThanOrEqual(60)
      expect((await app.wait('supabase:getSharedFictiveTasks')).error).toBe(TEAM_DATA_AWAY)
      expect((await app.wait('supabase:getStatus')).value).toMatchObject({ email: NOAM.email, away: {} })
    }
  }
  // What the database says about the request itself stays as it is, and nothing but a read is sent twice.
  const clock = makeClock(START), team = makeTeam(clock), app = await startTeamData(team, clock, { account: NOAM })
  const usage = { customer: 'Acme Labs', project: 'Website revamp', startDate: '2026-12-01', endDate: '2026-12-31' }
  const labelled = (text: string, headers?: HeadersInit) => () => new Response(text, { status: 400, headers })
  for (const [trouble, said] of [
    [json(400, 'P0001'), 'Invented answer'], [labelled('{"message":"Invented answer"}'), 'Invented answer'],
    [labelled('<html>gateway</html>', { 'content-type': 'application/json' }), TEAM_DATA_AWAY], ['offline', TEAM_DATA_AWAY], [json(503, 'PGRST002'), TEAM_DATA_AWAY]
  ] as const) {
    await app.wait('supabase:getStatus')
    team.trouble = call => call.includes('/rpc/') ? trouble : null
    team.calls.length = 0
    expect((await app.wait('supabase:getProjectUsage', usage)).error).toBe(said)
    expect(team.calls.filter(call => call.includes('/rpc/'))).toHaveLength(1)
  }
  expect(notInTeamData(TEAM_DATA_AWAY)).toBe('Not in the team data yet. The team data does not answer. It is copied by itself later.')
})

// The window. `x.answers` is false while the team server is away; then every question to it fails, and the status is what
// the main process sends in that time, with `x.last` for what it knows of the person. `x.noCopies`: only copying fails.
// `x.hrsTasks` is another answer of HRS to the question for the tasks. `x.person`: what the profile has besides, while the server answers.
// The invented HRS has a report on every third day, and the app copies one of today by itself. So today is emptied here, before
// anybody is signed in to HRS: the day under test is the only one that is copied, whatever today is.
async function withServer(ctx: Ctx, answers: boolean) {
  for (const next of [0, 1]) await ctx.web(dayjs().add(next, 'day').format('YYYY-MM-DD'), [])
  await ctx.page.evaluate(() => window.hrs.setPendingReportSyncMonths([]))
  await ctx.app.evaluate(({ ipcMain }, answers) => {
    const x = (globalThis as any).fixture, handlers = (ipcMain as any)._invokeHandlers as Map<string, (...a: any[]) => any>
    const tasks = handlers.get('supabase:getSharedFictiveTasks')!, status = handlers.get('supabase:getStatus')!
    const hrsTasks = handlers.get('hrs:getWorkLogs')!
    Object.assign(x, { answers, asked: 0, slowTasks: 0, copies: 0, signedIn: true })
    ipcMain.removeHandler('hrs:getWorkLogs')
    ipcMain.handle('hrs:getWorkLogs', (...a) => {
      if (x.hrsTasks === 'fail') throw Error('HRS returned 500')
      return x.hrsTasks ?? hrsTasks(...a)
    })
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', async (...a) => {
      x.asked++
      if (x.broken) throw Error(x.broken)
      const now = await status(...a)
      return x.answers ? x.person ? { ...now, profile: { ...now.profile, ...x.person } } : now : { ...now, profile: { ...now.profile, ...x.last }, away: { trying: false, tasks: (await tasks(null)).tasks } }
    })
    for (const name of ['getSharedFictiveTasks', 'getSharedFictiveTaskUsage', 'getProjectUsage', 'reserveReportCapacity', 'getWorkReports', 'prepareReportSync', 'syncWorkReports', 'getCommitments'].map(n => 'supabase:' + n)) {
      const real = handlers.get(name) ?? (() => ({ people: [], rows: [] }))
      ipcMain.removeHandler(name)
      ipcMain.handle(name, async (...a) => {
        if (name.endsWith('FictiveTasks')) await new Promise(done => setTimeout(done, x.slowTasks))
        if (name.endsWith('prepareReportSync')) x.copies++
        if (!x.answers || (x.noCopies && name.endsWith('prepareReportSync'))) throw Error('The team data does not answer.')
        return real(...a)
      })
    }
  }, answers)
  await ctx.page.clock.install()
  await restart(ctx.page)
}
async function restart(page: Page) {
  await page.reload()
  await page.evaluate(() => window.hrs.setTrayPinned(true))
  await expect(tab(page, 'Log')).toBeVisible()
}
const teamRow = (page: Page) => page.locator("[data-row='team']")
const waiting = (page: Page) => page.evaluate(() => window.hrs.getPendingReportSyncMonths())
async function logShared(page: Page, sentence: string) {
  await tab(page, 'Log').click()
  await lastMonth(page)
  await pickDay(page, days[0])
  await preview(page, sentence)
  await expect(smart(page).locator('select option:checked').first()).toContainText('Launch page')
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
}
const LATER = /Not in the team data yet\. The team data does not answer\. It is copied by itself later\./
const LAUNCH = [{ date: days[0], from: '09:00', customer: 'Acme Labs', task: 'Launch page', shared: '00000000-0000-4000-8000-000000000001', minutes: 60 }]

test('a start without the team server asks for no password, and the hours reach the shared task later', async () => run({ signedIn: false, shared: [{}] }, async ctx => {
  const { page, get, set, hours } = ctx
  await withServer(ctx, false)
  await tab(page, 'Settings').click()
  await expect(teamRow(page)).toContainText('Could not be reached')
  await expect(teamRow(page)).toContainText('The team data does not answer. Your hours are copied later.')
  await teamRow(page).getByRole('button', { name: /Team data/ }).first().click()
  await expect(teamRow(page)).toContainText('Employee number 44')
  await expect(page.getByLabel('Supabase e-mail')).toHaveCount(0)
  await expect(page.getByText(/team data is not connected|administrator links/i)).toHaveCount(0)
  await tab(page, 'My month').click()
  await expect(page.locator('.mm-row, .tu-item').filter({ hasText: 'Shared projects' }).first()).toContainText('Unavailable')

  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(LATER)).toBeVisible()
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 standup'])
  expect((await get()).sync).toEqual([])
  expect(await waiting(page)).toEqual(['fixture-id|44|' + days[0]])

  // It answers again. Nobody presses anything: the app asks within the minute, and copies the day.
  const { asked } = await get()
  await set({ answers: true })
  await page.clock.runFor(61_000)
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: unknown[] }) => sync.rows)).toEqual(LAUNCH)
  expect((await get()).asked - asked).toBeLessThanOrEqual(3)
  await expect.poll(() => waiting(page)).toEqual([])
  await expect(page.getByText(/Not in the team data yet/)).toHaveCount(0)
  await tab(page, 'Settings').click()
  await expect(teamRow(page)).not.toContainText('Could not be reached')
  await expect(teamRow(page)).toContainText('test@example.invalid')
  await expect(page.getByText('The team data does not answer')).toHaveCount(0)
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 standup'])
}))

test('a cap refuses only what is known not to fit: without the team server my own hours count', async () => run({ signedIn: false, shared: [{ cappedHours: 1.5, projectCappedHours: 20 }] }, async ctx => {
  const { page, get, set, hours } = ctx
  await withServer(ctx, false)
  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(LATER)).toBeVisible()
  expect((await hours())[days[0]]).toEqual(['101 09:00 10:00 standup'])
  await preview(page, 'Acme 10-11 planning')
  await expect(smart(page).locator('select option:checked').first()).toContainText('Launch page')
  await smart(page).getByRole('button', { name: 'Log work', exact: true }).click()
  await expect(smart(page).getByText('Launch page is capped at 1:30. Used so far: 1:00, so this does not fit.')).toBeVisible()
  expect((await hours())[days[0]]).toHaveLength(1)
  expect((await get()).reserved).toEqual([])
  await set({ answers: true })
  await page.clock.runFor(61_000)
  await expect.poll(async () => (await get()).sync.at(-1)?.rows).toEqual(LAUNCH)
}))

test('an account without an employee number logs work under a cap', async () => run({ signedIn: false, shared: [{ cappedHours: 10, projectCappedHours: 20 }], person: { employee_id: null } }, async ctx => {
  const { page, get, hours } = ctx
  await withServer(ctx, true)
  await logShared(page, 'Acme 9-10 standup')
  await expect.poll(async () => (await hours())[days[0]]).toEqual(['101 09:00 10:00 standup'])
  await expect(smart(page).getByText(/saved/i).first()).toBeVisible()
  expect((await get()).reserved).toEqual([])
}))

test('a server that goes away while the app runs gets the hours when it is back', async () => run({ signedIn: false, shared: [{}] }, async ctx => {
  const { page, get, set } = ctx
  await withServer(ctx, true)
  await tab(page, 'Log').click()
  await expect.poll(async () => (await get()).asked).toBeGreaterThan(0)
  await set({ answers: false })
  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(LATER)).toBeVisible()
  // Opening the window asks at once, but not twice in a minute.
  const open = () => page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const before = (await get()).asked
  await open()
  await open()
  await page.clock.runFor(1000)
  expect((await get()).asked).toBe(before)
  await set({ answers: true })
  await page.clock.fastForward(50_000)
  await page.clock.runFor(11_000)
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: unknown[] }) => sync.rows)).toEqual(LAUNCH)
  await expect(page.getByText(/Not in the team data yet/)).toHaveCount(0)
}))

test('a start before the team data ever answered here: the day waits for the person whose sign-in is stored', async () => run({ signedIn: false, shared: [{}], last: { employee_id: null, display_name: null } }, async ctx => {
  const { page, get, set } = ctx
  await withServer(ctx, false)
  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(LATER)).toBeVisible()
  expect(await waiting(page)).toEqual(['fixture-id|unassigned|' + days[0]])
  await set({ answers: true })
  await page.clock.runFor(61_000)
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: unknown[] }) => sync.rows)).toEqual(LAUNCH)
  await expect.poll(() => waiting(page)).toEqual([])
  await expect(page.getByText(/Not in the team data yet/)).toHaveCount(0)
}))

test('the network that is back right after a question is used when the minute is over, not after the long pause', async () => run({ signedIn: false, shared: [{}] }, async ctx => {
  const { page, get, set } = ctx
  await withServer(ctx, false)
  await expect.poll(async () => (await get()).asked).toBeGreaterThan(0)
  const start = (await get()).asked
  await page.clock.runFor(61_000)
  await expect.poll(async () => (await get()).asked).toBe(start + 1)
  await set({ answers: true })
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.clock.runFor(50_000)
  expect((await get()).asked).toBe(start + 1)
  await page.clock.runFor(11_000)
  await expect.poll(async () => (await get()).asked).toBe(start + 2)
  await tab(page, 'Settings').click()
  await expect(teamRow(page)).toContainText('test@example.invalid')
  await expect(teamRow(page)).not.toContainText('Could not be reached')
}))

test('a server that answers and still copies nothing is left in peace, longer each time', async () => run({ signedIn: false, shared: [{}] }, async ctx => {
  const { page, get, set } = ctx
  await withServer(ctx, true)
  await set({ noCopies: true })
  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(LATER)).toBeVisible()
  await expect.poll(() => waiting(page)).toEqual(['fixture-id|44|' + days[0]])
  const { copies } = await get()
  for (let minute = 0; minute < 12; minute++) {
    await page.clock.runFor(58_000)
    // The three attempts of one round.
    for (let step = 0; step < 4; step++) { await page.waitForTimeout(60); await page.clock.runFor(500) }
  }
  // After 1, 2 and 4 minutes. Once a minute it would be 36.
  expect((await get()).copies - copies).toBeGreaterThanOrEqual(6)
  expect((await get()).copies - copies).toBeLessThanOrEqual(12)
  await set({ noCopies: false })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.clock.runFor(61_000)
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: unknown[] }) => sync.rows)).toEqual(LAUNCH)
}))

test('a day waits while HRS does not say its tasks, and not when there is none today', async () => run({ signedIn: false, shared: [{}], sbFail: [days[0]] }, async ctx => {
  const { page, get, set, web } = ctx
  await withServer(ctx, true)
  await web(days[0], [row(102, '10:00', '11:00', 'Triage')])
  await logShared(page, 'Acme 9-10 standup')
  // Until this stands there the app still tries.
  await expect(smart(page).getByText(/Not in the team data yet/)).toBeVisible()
  await expect.poll(() => waiting(page)).toEqual(['fixture-id|44|' + days[0]])
  await set({ sbFail: [], hrsTasks: 'fail', copies: 0 })
  await restart(page)
  await tab(page, 'Settings').click()
  await expect(teamRow(page)).toContainText('test@example.invalid')
  await page.clock.runFor(5_000)
  expect((await get()).copies).toBe(0)
  // The projects ended with the year, and nobody has given out the next ones.
  await set({ hrsTasks: [] })
  await tab(page, 'Log').click()
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: { task: string }[] }) => sync.rows.map(item => item.task)).sort(), { timeout: 15_000 }).toEqual(['Launch page', 'Triage'])
  await expect.poll(() => waiting(page)).toEqual([])
}))

test('a waiting day is copied only when the shared tasks are known', async () => run({ signedIn: false, shared: [{}], sbFail: [days[0]] }, async ctx => {
  const { page, get, set } = ctx
  await withServer(ctx, true)
  await logShared(page, 'Acme 9-10 standup')
  await expect(smart(page).getByText(/Not in the team data yet/)).toBeVisible()
  await expect.poll(() => waiting(page)).toEqual(['fixture-id|44|' + days[0]])
  // The next start: the shared tasks come later than everything else.
  await set({ sbFail: [], slowTasks: 1500 })
  await restart(page)
  await expect.poll(async () => (await get()).sync.flatMap((sync: { rows: unknown[] }) => sync.rows), { timeout: 15_000 }).toEqual(LAUNCH)
  await expect.poll(() => waiting(page)).toEqual([])
}))

test('an answer that comes after a sign-out puts no shared task on the screen', async () => run({ signedIn: false, shared: [{}] }, async ctx => {
  const { page, app, set } = ctx
  await withServer(ctx, true)
  await set({ slowTasks: 2500 })
  await app.evaluate(({ ipcMain }) => {
    const x = (globalThis as any).fixture, status = (ipcMain as any)._invokeHandlers.get('supabase:getStatus'), tasks = (ipcMain as any)._invokeHandlers.get('supabase:getSharedFictiveTasks')
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', async (...a) => (x.out ? { configured: true, hasPublishableKey: true, url: 'https://example.invalid', email: null, profile: null } : status(...a)))
    ipcMain.removeHandler('supabase:signOut')
    ipcMain.handle('supabase:signOut', () => { x.out = true; x.late = x.reading; return true })
    ipcMain.removeHandler('supabase:getSharedFictiveTasks')
    ipcMain.handle('supabase:getSharedFictiveTasks', async (...a) => { x.reading = (x.reading ?? 0) + 1; try { return await tasks(...a) } finally { x.reading-- } })
  })
  await tab(page, 'Settings').click()
  await teamRow(page).getByRole('button', { name: /Team data/ }).first().click()
  const reading = async () => (await ctx.get()).reading
  await expect.poll(async () => { await page.clock.runFor(5_000); return reading() }, { timeout: 20_000 }).toBeGreaterThan(0)
  await teamRow(page).getByRole('button', { name: /^Sign out/ }).click()
  await expect(page.getByLabel('Supabase e-mail')).toBeVisible()
  expect((await ctx.get()).late).toBeGreaterThan(0)
  await expect.poll(reading).toBe(0)
  await tab(page, 'Log').click()
  await preview(page, 'Acme yesterday 9-10 standup')
  await expect(smart(page).getByLabel('Draft comment')).toHaveValue('standup')
  await expect(smart(page).locator('option', { hasText: 'Design sync' })).not.toHaveCount(0)
  await expect(smart(page).locator('option', { hasText: 'Launch page' })).toHaveCount(0)
}))

test('a first read that fails does not look like "not connected", and its error goes with the next answer', async () => run({ signedIn: false, shared: [{}], broken: 'permission denied for table profiles' }, async ctx => {
  const { page, set } = ctx
  await withServer(ctx, true)
  await tab(page, 'My month').click()
  const shared = page.locator('.mm-row, .tu-item').filter({ hasText: 'Shared projects' }).first()
  await expect(shared).toContainText('Unavailable')
  await tab(page, 'Settings').click()
  await expect(teamRow(page)).toContainText('Could not be reached')
  await expect(teamRow(page)).toContainText('The team data did not accept this.')
  await teamRow(page).getByRole('button', { name: /Team data/ }).first().click()
  await expect(page.getByLabel('Supabase e-mail')).toHaveCount(0)
  await set({ broken: '' })
  await page.clock.runFor(61_000)
  await expect(teamRow(page)).toContainText('test@example.invalid')
  await expect(teamRow(page)).not.toContainText(/did not accept|Could not be reached/)
  await tab(page, 'My month').click()
  await expect(shared).not.toContainText(/Unavailable|Not connected/)
}))

test('nobody counts as a manager while the team data does not answer, and Team is back with the first answer', async () => withTeam(async (page, app) => {
  await tab(page, 'Team').click()
  await expect(page.getByText('Dana Levi').first()).toBeVisible()
  await app.evaluate(({ ipcMain, BrowserWindow }) => {
    const x = ((globalThis as any).fixture = { answers: false }), status = (ipcMain as any)._invokeHandlers.get('supabase:getStatus')
    ipcMain.removeHandler('supabase:getStatus')
    ipcMain.handle('supabase:getStatus', async (...a) => {
      const now = await status(...a)
      return x.answers ? now : { ...now, profile: { ...now.profile, role: 'employee' }, away: { trying: false, tasks: [] } }
    })
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('app:trayOpened')
  })
  await expect(tab(page, 'Team')).toHaveCount(0)
  await expect(page.getByText('Dana Levi')).toHaveCount(0)
  await app.evaluate(() => { (globalThis as any).fixture.answers = true })
  await page.clock.runFor(61_000)
  await tab(page, 'Team').click()
  await expect(page.getByText('Dana Levi').first()).toBeVisible()
}))

test('a day of the manager that cannot be copied does not take Team away', async () => withTeam(async (page, app) => {
  await app.evaluate(({ ipcMain }) => {
    const x = ((globalThis as any).fixture = { copies: 0 })
    ipcMain.removeHandler('supabase:prepareReportSync')
    ipcMain.handle('supabase:prepareReportSync', () => { x.copies++; throw Error('The team data does not answer.') })
  })
  await tab(page, 'Team').click()
  await expect(page.getByText('Dana Levi').first()).toBeVisible()
  await page.evaluate(() => window.hrs.setPendingReportSyncMonths(['e2e-manager|1|2026-12-22']))
  await restart(page)
  await tab(page, 'Team').click()
  await expect(page.getByText('Dana Levi').first()).toBeVisible()
  await expect.poll(() => app.evaluate(() => (globalThis as any).fixture.copies), { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
  await expect(page.getByText('Dana Levi').first()).toBeVisible()
  await expect(tab(page, 'Team')).toBeVisible()
}))
