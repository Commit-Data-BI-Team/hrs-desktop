import { expect, test } from '@playwright/test'
import { buildSync } from 'esbuild'
import { EventEmitter } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { MicrosoftError, MicrosoftProblem, MicrosoftToken } from '../../electron/microsoft/token'

// One Microsoft sign-in for the calendar and the mail: the program runs once at a time, and its token stays in memory for both.
// The app's own modules run here with a small script in place of scripts/meetings_fetch.py. No browser is started.
const standIns = ['electron', 'pythonRuntime', 'app/preferences']
let dir = '', code = ''
test.beforeAll(() => {
  code = buildSync({
    stdin: { contents: "export * from './ipc/meetings'\nexport * from './microsoft/token'", resolveDir: path.resolve('electron'), loader: 'ts' },
    bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node20', logLevel: 'error', external: ['electron', '*/pythonRuntime', '*/app/preferences']
  }).outputFiles[0].text
})
test.beforeEach(async () => { dir = await realpath(await mkdtemp(path.join(tmpdir(), 'hrs-microsoft-'))) })
test.afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

/** What the program does: its lines, then what it gives and its end, at once, after a choice for DUO (`duo`), or when the test lets it go on (`hold`). */
type Play = { out?: unknown[]; err?: string[]; code?: number; duo?: boolean; hold?: boolean }
// It writes into a file how it was started and what it heard.
const SCRIPT = `
const { appendFileSync, existsSync } = require('node:fs'), { PLAY, SAID, MS_USERNAME, MS_PASSWORD, GRAPH_ACCESS_TOKEN, MEETINGS_GIVE_SIGN_IN } = process.env, play = JSON.parse(PLAY)
const say = what => appendFileSync(SAID, JSON.stringify(what) + '\\n')
const end = () => {
  for (const line of play.out ?? []) console.log(typeof line === 'string' ? line : JSON.stringify(line))
  process.exit(play.code ?? 0)
}
say({ how: process.argv.slice(2).join(' '), user: MS_USERNAME, given: GRAPH_ACCESS_TOKEN, gives: MEETINGS_GIVE_SIGN_IN, ...(MS_PASSWORD ? {} : { password: 'none' }) })
for (const line of play.err ?? []) console.error(line)
process.on('SIGTERM', () => {})
process.stdin.on('data', line => { say(JSON.parse(line)); end() })
process.stdin.on('end', () => { say('closed'); process.exit(1) })
if (play.duo) process.stderr.write('__HRS_DUO_ACTION_REQUIRED__\\n')
else if (play.hold) setInterval(() => { if (existsSync(SAID + '-go')) end() }, 20)
else end()
`
type Handler = (event: { sender: unknown }, value?: unknown) => Promise<any>
type Modules = {
  registerMeetingsIpc(): void
  calendarUserChanged(user: string): Promise<void>
  forgetMicrosoftToken(): void
  microsoftToken(how: { need: string; ask?: boolean; quiet?: boolean; refused?: string; sender: unknown; signal: AbortSignal; progress: (line: string) => void }): Promise<MicrosoftToken>
  MicrosoftError: typeof MicrosoftError
}
const dana = 'dana@example.invalid', omer = 'omer@example.invalid', inSeconds = (seconds: number) => Math.floor(Date.now() / 1000) + seconds
const token = (name: string, more: Partial<MicrosoftToken> = {}): MicrosoftToken =>
  ({ token: 'invented-' + name, account: dana, expires: inSeconds(3600), scopes: ['Calendars.Read', 'Mail.Read'], ...more })
const month = { month: '2026-12', count: 0, meetings: [] }, READS_MAIL = '--browser chrome --token --need Mail.Read', READS_CALENDAR = '--browser chrome --headless --month 2026-12'

/** `limits`: long times of the app that are short here, by their milliseconds. */
async function desktop({ phone = false, limits = {} as Record<number, number> } = {}) {
  const said = path.join(dir, 'said.txt'), script = path.join(dir, 'script.cjs'), handlers: Record<string, Handler> = {}, saved = { user: dana, password: 'invented-password' }
  await writeFile(said, ''); await writeFile(script, SCRIPT)
  const parts: Record<string, unknown> = {
    electron: { app: { getPath: () => dir }, ipcMain: { handle: (name: string, answer: Handler) => { handlers[name] = answer } } },
    pythonRuntime: { canShowWindow: !phone, resolvePythonRunner: () => ({ bin: process.execPath, args: [script] }) },
    'app/preferences': { calendarPassword: async () => saved.password, getPreferences: () => ({ meetingsUsername: saved.user }) }
  }
  const real = createRequire(path.resolve('package.json')), made = { exports: {} as Modules }, short = (ms: number) => limits[ms] ?? ms
  new Function('require', 'module', 'setTimeout', 'AbortSignal', code)(
    (name: string) => parts[standIns.find(part => name.endsWith(part)) ?? ''] ?? real(name), made,
    (run: () => void, ms: number) => setTimeout(run, short(ms)), { any: (all: AbortSignal[]) => AbortSignal.any(all), timeout: (ms: number) => AbortSignal.timeout(short(ms)) })
  const it = made.exports
  it.registerMeetingsIpc()
  const page = (id: number) => {
    const heard: unknown[][] = []
    return Object.assign(new EventEmitter(), { id, heard, isDestroyed: () => false, send(...message: unknown[]) { heard.push(message); this.emit('heard', message[0]) } })
  }
  const sender = page(1), progress: string[] = []
  const microsoft = (how: { need?: string; ask?: boolean; quiet?: boolean; refused?: string; signal?: AbortSignal; sender?: unknown } = {}) =>
    it.microsoftToken({ need: 'Mail.Read', sender, signal: new AbortController().signal, progress: line => progress.push(line), ...how })
  const started = async () => (await readFile(said, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line))
  return {
    ...it, sender, saved, progress, page, microsoft, started, handlers,
    play: (play: Play) => { Object.assign(process.env, { PLAY: JSON.stringify(play), SAID: said }) },
    goOn: () => writeFile(said + '-go', ''),
    calendar: (username = dana) => handlers['meetings:run']({ sender }, { browser: 'chrome', month: '2026-12', username, password: null }),
    /** The name of the token, or the problem. */
    get: (how?: Parameters<typeof microsoft>[0]) => microsoft(how).then(({ token }) => token.replace('invented-', ''), (error: MicrosoftError) => { expect(error).toBeInstanceOf(it.MicrosoftError); return error.problem }),
    times: async () => (await started()).filter(line => line.how).length,
    /** The program that was stopped has ended. */
    closed: () => expect.poll(async () => (await started()).at(-1), { timeout: 4000 }).toBe('closed')
  }
}

test('a token comes from the program once and from memory after that, and no page ever gets it', async () => {
  const app = await desktop(), one = token('one')
  app.play({ out: [one], err: ['Opening Chrome for Microsoft Graph authentication.'] })
  expect(await app.microsoft()).toEqual(one)
  expect(await app.microsoft({ need: 'mail.read' })).toEqual(one)
  expect(await app.microsoft({ need: 'Calendars.Read' })).toEqual(one)
  expect(await app.started()).toEqual([{ how: READS_MAIL + ' --headless', user: dana }])
  expect(app.progress).toEqual(['Opening Chrome for Microsoft Graph authentication.'])
  expect(app.sender.heard).toEqual([['meetings:progress', 'Opening Chrome for Microsoft Graph authentication.']])
  // Every listener on the page is gone again.
  expect(['destroyed', 'render-process-gone', 'did-start-navigation'].map(name => app.sender.listenerCount(name))).toEqual([0, 0, 0])
})

test('a token in memory counts for its user only, for what it can read, and until two minutes before its end', async () => {
  const app = await desktop()
  for (const [name, more] of [['over', { expires: inSeconds(100) }], ['calendar', { scopes: ['Calendars.Read', 'Mail.ReadBasic'] }]] as const) {
    app.play({ out: [token(name, more as Partial<MicrosoftToken>), month] })
    await app.calendar()
    app.play({ out: [token('new')] })
    expect(await app.get()).toBe('new')
  }
  app.play({ out: [token('omer', { account: omer })] })
  app.saved.user = omer
  expect(await app.get()).toBe('omer')
  app.saved.user = ' Omer@Example.invalid'
  app.play({ out: [token('another')] })
  expect(await app.get()).toBe('omer')
  app.forgetMicrosoftToken()
  expect(await app.get()).toBe('another')
  // Another user was saved, or the calendar was disconnected.
  await app.calendarUserChanged('')
  app.play({ out: [token('last', { scopes: ['Mail.ReadWrite'] })] })
  expect(await app.get()).toBe('last')
  expect(await app.get()).toBe('last')
  expect(await app.times()).toBe(7)
})

test('it ends with the signal, with the page, and with Cancel, and its browser with it', async () => {
  const app = await desktop()
  app.play({ hold: true })
  expect(await app.get({ signal: AbortSignal.abort() })).toBe('stopped')
  expect(await app.get({ sender: { ...app.page(3), isDestroyed: () => true, once() {}, on() {}, removeListener() {} } })).toBe('stopped')
  expect(await app.started()).toEqual([])
  const task = new AbortController()
  for (const [index, stop] of [
    () => task.abort(), () => app.sender.emit('destroyed'), () => app.sender.emit('did-start-navigation', {}, 'file:///app', false, true), () => app.handlers['meetings:cancel']({ sender: app.sender })
  ].entries()) {
    const running = app.get(index ? {} : { signal: task.signal })
    await expect.poll(app.times).toBe(index + 1)
    stop()
    expect(await running).toBe('stopped')
    await app.closed()
  }
  // Stopped in its first moment, it starts no program.
  const early = new AbortController(), soon = app.get({ signal: early.signal })
  early.abort()
  expect(await soon).toBe('stopped')
  expect(await app.times()).toBe(4)
})

test('DUO is asked for and answered like for the calendar, by the page that waits for the token', async () => {
  const app = await desktop()
  app.play({ duo: true, out: [token('approved')] })
  const asked = new Promise(done => app.sender.on('heard', channel => { if (channel === 'meetings:duo-action-required') done(true) })), running = app.get()
  await asked
  await expect(app.handlers['meetings:duo-action']({ sender: app.page(2) }, { action: 'push', passcode: null })).rejects.toThrow('no pending DUO')
  expect(await app.handlers['meetings:cancel']({ sender: app.page(2) })).toBe(false)
  await app.handlers['meetings:duo-action']({ sender: app.sender }, { action: 'passcode', passcode: '123456' })
  expect(await running).toBe('approved')
  expect((await app.started())[1]).toEqual({ action: 'passcode', passcode: '123456' })
  expect(app.progress).toEqual(['Choose a DUO verification method.'])
})

test('a quiet sign-in tells the page nothing and asks it nothing, and gets no password to type', async () => {
  const app = await desktop()
  app.saved.password = ''
  app.play({ out: [token('of-session')], err: ['Opening Chrome for Microsoft Graph authentication.', 'Waiting for DUO approval and Microsoft redirect (20s remaining).'] })
  expect(await app.get({ quiet: true })).toBe('of-session')
  expect(await app.started()).toEqual([{ how: READS_MAIL + ' --headless --quiet', user: dana, password: 'none' }])
  expect(await app.get({ quiet: true })).toBe('of-session')
  app.forgetMicrosoftToken()
  // It came to a page that wants the password, or an approval in DUO.
  app.play({ out: [{ problem: 'person' }], code: 3 })
  expect(await app.get({ quiet: true })).toBe('duo')
  // A program that asks all the same ends at once, and not after the two minutes for a choice.
  app.saved.password = 'invented-password'
  app.play({ duo: true })
  expect(await app.get({ quiet: true })).toBe('duo')
  await expect(app.handlers['meetings:duo-action']({ sender: app.sender }, { action: 'push', passcode: null })).rejects.toThrow('no pending DUO')
  await app.closed()
  expect((await app.started()).slice(1)).toEqual([...Array(2).fill({ how: READS_MAIL + ' --headless --quiet', user: dana, password: 'none' }), 'closed'])
  expect(app.sender.heard).toEqual([])
})

test('a token that Microsoft refused does not come back, from memory or from the browser', async () => {
  const app = await desktop()
  app.play({ out: [token('one')] })
  expect(await app.get()).toBe('one')
  app.play({ out: [token('two')] })
  expect(await app.get({ refused: 'invented-one' })).toBe('two')
  // Somebody else brought a new one meanwhile, and that is enough.
  expect(await app.get({ refused: 'invented-one' })).toBe('two')
  app.play({ out: [token('three')] })
  expect(await app.get({ refused: 'invented-two', quiet: true })).toBe('three')
  expect((await app.started()).map(({ how }) => how)).toEqual([' --headless', ' --headless --renew', ' --headless --quiet --renew'].map(more => READS_MAIL + more))
  // Without a new one the refused one is gone all the same.
  app.play({ out: [{ problem: 'person' }], code: 3 })
  expect(await app.get({ refused: 'invented-three', quiet: true })).toBe('duo')
  app.play({ out: [token('four')] })
  expect(await app.get()).toBe('four')
})

test('a refused token that the calendar brings once more is no new one', async () => {
  const app = await desktop()
  app.play({ hold: true, out: [token('old'), month] })
  const sync = app.calendar()
  await expect.poll(app.times).toBe(1)
  const mail = app.get({ refused: 'invented-old' })
  await expect.poll(() => app.progress).toHaveLength(1)
  app.play({ out: [token('new')] })
  await app.goOn()
  expect([await sync, await mail]).toEqual([month, 'new'])
})

test('a quiet sign-in waits for the calendar like every other one', async () => {
  const app = await desktop()
  app.play({ hold: true, out: [token('of-calendar'), month] })
  const sync = app.calendar()
  await expect.poll(app.times).toBe(1)
  const quiet = app.get({ quiet: true })
  await expect.poll(() => app.progress).toEqual(['Waiting for the Microsoft sign-in that is running.'])
  await app.goOn()
  expect([await sync, await quiet, await app.times()]).toEqual([month, 'of-calendar', 1])
})

test('a sync that the person begins during a quiet sign-in waits for it, and then asks for itself', async () => {
  const app = await desktop(), waits = ['meetings:progress', 'Waiting for the Microsoft sign-in that is running.']
  app.play({ hold: true, out: [{ problem: 'person' }], code: 3 })
  const quiet = app.get({ quiet: true })
  await expect.poll(app.times).toBe(1)
  const sync = app.calendar()
  await expect.poll(() => app.sender.heard).toEqual([waits])
  app.play({ duo: true, out: [month] })
  await app.goOn()
  expect(await quiet).toBe('duo')
  await expect.poll(() => app.sender.heard).toEqual([waits, ['meetings:duo-action-required'], ['meetings:progress', 'Choose a DUO verification method.']])
  await app.handlers['meetings:duo-action']({ sender: app.sender }, { action: 'push', passcode: null })
  expect(await sync).toEqual(month)
  expect((await app.started()).map(line => line.how ?? line.action)).toEqual([READS_MAIL + ' --headless --quiet', READS_CALENDAR, 'push'])
})

test('while the calendar syncs the token waits for it, and mostly comes with it', async () => {
  const app = await desktop()
  app.play({ hold: true, out: [token('of-calendar'), month] })
  const sync = app.calendar()
  await expect.poll(app.times).toBe(1)
  const both = Promise.all([app.get(), app.get()])
  await expect.poll(() => app.progress).toHaveLength(2)
  await app.goOn()
  expect(await sync).toEqual(month)
  expect(await both).toEqual(['of-calendar', 'of-calendar'])
  expect(await app.times()).toBe(1)
  expect(app.progress[0]).toBe('Waiting for the Microsoft sign-in that is running.')
})

test('a calendar sync that brings no token is followed by a sign-in, one for everybody who waits', async () => {
  const app = await desktop()
  app.play({ hold: true, out: [month] })
  const sync = app.calendar()
  await expect.poll(app.times).toBe(1)
  const both = Promise.all([app.get(), app.get()])
  await expect.poll(() => app.progress).toHaveLength(2)
  app.play({ out: [token('of-mail')] })
  await app.goOn()
  await sync
  expect(await both).toEqual(['of-mail', 'of-mail'])
  expect((await app.started()).map(line => line.how)).toEqual([READS_CALENDAR, READS_MAIL + ' --headless'])
})

test('it does not wait for ever, waiting can be stopped, and the calendar goes on', async () => {
  const app = await desktop({ limits: { [5 * 60_000]: 150 } })
  app.play({ hold: true, out: [month] })
  const sync = app.calendar(), stop = new AbortController()
  await expect.poll(app.times).toBe(1)
  const stopped = app.get({ signal: stop.signal }), page = app.page(2), left = app.get({ sender: page })
  stop.abort()
  expect(await stopped).toBe('stopped')
  page.emit('did-start-navigation', {}, 'file:///app', false, true)
  expect(await left).toBe('stopped')
  expect(await app.get()).toBe('busy')
  await app.goOn()
  expect(await sync).toEqual(month)
})

test('a calendar sync waits for the sign-in of the mail and takes it over, and Cancel ends only the waiting', async () => {
  const app = await desktop({ limits: { [5 * 60_000]: 400 } }), told = (sync: Promise<unknown>) => sync.then(() => 'read', (error: Error) => error.message)
  app.play({ hold: true, out: [token('of-mail')] })
  const mail = app.get()
  await expect.poll(app.times).toBe(1)
  const cancelled = told(app.calendar())
  await expect.poll(() => app.sender.heard).toEqual([['meetings:progress', 'Waiting for the Microsoft sign-in that is running.']])
  await expect(app.calendar()).rejects.toThrow('A meeting sync is already running in this window.')
  expect(await app.handlers['meetings:cancel']({ sender: app.page(2) })).toBe(false)
  expect(await app.handlers['meetings:cancel']({ sender: app.sender })).toBe(true)
  expect(await cancelled).toBe('Meeting sync cancelled.')
  const closed = told(app.calendar())
  app.sender.emit('did-start-navigation', {}, 'file:///app', false, true)
  // The page of the sign-in is the same one here, so it ends as well.
  expect([await closed, await mail]).toEqual(['Meeting sync cancelled.', 'stopped'])
  await app.closed()

  const again = app.get()
  await expect.poll(app.times).toBe(2)
  const sync = app.calendar()
  app.play({ out: [month] })
  await app.goOn()
  expect([await again, await sync]).toEqual(['of-mail', month])
  // The sync did not sign in once more.
  expect((await app.started()).at(-1)).toEqual({ how: READS_CALENDAR, user: dana, given: 'invented-of-mail', gives: '1' })
})

test('when the mail is stopped and pressed again at once, a calendar sync that waits also waits for the second sign-in', async () => {
  const app = await desktop(), stop = new AbortController()
  app.play({ hold: true, out: [token('of-mail')] })
  const mail = app.get({ signal: stop.signal })
  await expect.poll(app.times).toBe(1)
  const sync = app.calendar().catch((error: Error) => error.message)
  await expect.poll(() => app.sender.heard).toHaveLength(1)
  stop.abort()
  const again = app.get()
  expect(await mail).toBe('stopped')
  await expect.poll(app.times).toBe(2)
  app.play({ out: [month] })
  await app.goOn()
  expect([await again, await sync]).toEqual(['of-mail', month])
  expect((await app.started()).at(-1)).toEqual({ how: READS_CALENDAR, user: dana, given: 'invented-of-mail', gives: '1' })
})

test('a calendar sync does not wait for ever', async () => {
  const app = await desktop({ limits: { [5 * 60_000]: 150 } })
  app.play({ duo: true })
  const running = app.get()
  await expect.poll(app.times).toBe(1)
  await expect(app.calendar()).rejects.toThrow('Another Microsoft sign-in is still running. Try again when it is done.')
  await app.handlers['meetings:cancel']({ sender: app.sender })
  expect(await running).toBe('stopped')
  await app.closed()
})

test('every problem has its name, and the words of the program', async () => {
  const app = await desktop({ limits: { [15 * 60_000]: 400, [120_000]: 150 } }), problem = async (play: Play) => { app.play(play); return app.get() }
  const says: Array<[MicrosoftProblem, string]> = [
    ['password', 'Microsoft rejected the saved username or password. Open Settings, Calendar, save the current Microsoft password, then sync again.'],
    ['password', 'The Microsoft password has expired and must be changed before meetings can sync.'],
    ['user', 'Microsoft could not find the saved account. Open Settings, Calendar, and verify the saved username.'],
    ['user', 'Microsoft opened the calendar of another account than the saved user name.'],
    ['duo', 'DUO verification timed out. Start a new sync.'],
    ['duo', 'The DUO push button is not available on the sign-in page.'],
    ['late', 'DUO was approved, but Graph Explorer did not complete its Microsoft token exchange.'],
    ['late', "Microsoft's question for your permission was not answered in time."],
    ['late', 'Microsoft did not show its page for your permission.'],
    ['stopped', 'The window of Microsoft was closed before an answer.'],
    ['chrome', 'Google Chrome was not found. Install Chrome and try again.'],
    ['other', 'Microsoft gave a token that does not say what it may read.'],
    ['other', 'Failed to obtain Graph access token from browser automation.']
  ]
  for (const [name, words] of says) expect([await problem({ err: ['Traceback (most recent call last):', 'RuntimeError: ' + words], code: 1 }), words]).toEqual([name, words])
  expect(await problem({ err: ['selenium.common.exceptions.WebDriverException: Message: unknown error: net::ERR_INTERNET_DISCONNECTED'], code: 1 })).toBe('network')
  expect(await problem({ err: ['selenium.common.exceptions.SessionNotCreatedException: Message: session not created: Chrome instance exited'], code: 1 })).toBe('chrome')
  for (const name of ['permission', 'admin', 'declined'] as const) expect(await problem({ out: [{ problem: name }], code: 3 })).toBe(name)
  expect(await problem({ out: [{ problem: 'something new' }], code: 3 })).toBe('other')
  expect(await problem({ out: ['no token'] })).toBe('other')
  // The limits of the app: for the whole run, and for the choice at DUO.
  expect(await problem({ hold: true })).toBe('late')
  await app.closed()
  expect(await problem({ duo: true })).toBe('duo')
  await app.closed()
  // The words are for the person, and the phone can meet an older program.
  app.play({ err: ['RuntimeError: ' + says[0][1]], code: 1 })
  await expect(app.microsoft()).rejects.toThrow(says[0][1])
  app.play({ err: ['meetings_fetch.py: error: unrecognized arguments: --token --need Mail.Read'], code: 2 })
  await expect(app.microsoft()).rejects.toThrow('HRS Desktop on the computer is too old for this. Update it there.')
  app.saved.password = ''
  const before = await app.times()
  expect(await app.get()).toBe('password')
  app.saved.user = ' '
  expect(await app.get()).toBe('user')
  expect(await app.times()).toBe(before)
})

test('the question for the permission opens a window on the computer, never from the phone', async () => {
  const app = await desktop()
  app.play({ out: [{ problem: 'permission' }], code: 3 })
  expect(await app.get()).toBe('permission')
  app.play({ out: [token('allowed')] })
  expect(await app.get({ ask: true })).toBe('allowed')
  expect((await app.started()).map(line => line.how)).toEqual([READS_MAIL + ' --headless', READS_MAIL + ' --ask'])
  // Allowed already: nothing opens.
  expect(await app.get({ ask: true })).toBe('allowed')
  expect(await app.times()).toBe(2)
  const phone = await desktop({ phone: true })
  phone.play({ out: [token('of-phone')] })
  expect(await phone.get({ ask: true })).toBe('permission')
  expect(await phone.started()).toEqual([])
  expect(await phone.get()).toBe('of-phone')
  expect(await phone.get({ ask: true })).toBe('of-phone')
})

test('the calendar uses the token in memory, brings a new one, and gets only its meetings from the program', async () => {
  const app = await desktop()
  app.play({ out: [token('of-calendar'), month] })
  expect(await app.calendar()).toEqual(month)
  expect(await app.get()).toBe('of-calendar')
  app.play({ out: [month] })
  expect(await app.calendar()).toEqual(month)
  expect(await app.calendar(omer)).toEqual(month)
  expect(await app.started()).toEqual([
    { how: READS_CALENDAR, user: dana, gives: '1' }, { how: READS_CALENDAR, user: dana, gives: '1', given: 'invented-of-calendar' }, { how: READS_CALENDAR, user: omer, gives: '1' }
  ])
  // Microsoft did not accept it any more, and the program signed in again.
  app.play({ out: [token('newer'), month] })
  await app.calendar()
  expect(await app.get()).toBe('newer')
  // Another failure says nothing about the token. Microsoft can be busy, for example with the mail that is read beside it.
  app.play({ err: ['RuntimeError: Graph calendar request failed (429); no partial month was imported.'], code: 1 })
  await expect(app.calendar()).rejects.toThrow('Graph calendar request failed (429)')
  expect(await app.get()).toBe('newer')
  // One that is no longer accepted is gone at once, also when the person cancels the sign-in after it.
  app.play({ err: ['Microsoft no longer accepts the sign-in from before. Signing in again.'], hold: true })
  const cancelled = app.calendar().catch((error: Error) => error.message)
  await expect.poll(() => app.sender.heard.at(-1)?.[1]).toContain('no longer accepts')
  await app.handlers['meetings:cancel']({ sender: app.sender })
  expect(await cancelled).toBe('Meeting sync cancelled.')
  app.play({ out: [token('after')] })
  expect(await app.get()).toBe('after')
  // The meetings are checked as strictly as before.
  app.play({ out: [token('of-calendar'), { ...month, more: 1 }] })
  await expect(app.calendar()).rejects.toThrow('Invalid meetings JSON')
  expect(JSON.stringify(app.sender.heard)).not.toContain('invented-')
})
