import { expect, test } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'vite'
import { browsersOf, calendarProfile } from '../../electron/app/calendarBrowser'

// The hidden browser of the meeting sync: Cancel closes it, a leftover of a crash is ended, no other Chrome is touched,
// and nobody gets the browser that another person signed in with.
// The app's own handlers run here with a small script in place of the calendar script. No Chrome is started.
let dir = '', code = ''
const file = 'electron/ipc/meetings.ts'
const standIns = ['electron', 'pythonRuntime', 'app/preferences']
test.beforeAll(async () => {
  const made = await build({
    configFile: false, logLevel: 'silent',
    build: { write: false, minify: false, target: 'node20', lib: { entry: path.resolve(file), formats: ['cjs'], fileName: 'meetings' },
      rollupOptions: { external: id => id.startsWith('node:') || standIns.some(name => id.endsWith(name)) } }
  })
  code = (Array.isArray(made) ? made : [made]).flatMap(part => ('output' in part ? part.output : [])).map(part => (part.type === 'chunk' ? part.code : '')).join('\n')
})
test.beforeEach(async () => { dir = await realpath(await mkdtemp(path.join(tmpdir(), 'hrs-calendar-'))) })
test.afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

// It says what happens in a file. A signal alone does not end it: only a program that is asked in the right way can close its browser.
const SCRIPT = `
const say = text => require('node:fs').appendFileSync(process.env.SAID, text + '\\n')
process.on('SIGTERM', () => {})
process.stdin.on('data', line => say('choice ' + String(line).trim()))
process.stdin.on('end', () => setTimeout(() => { say('closed'); process.exit(1) }, 300))
say('started ' + require('node:path').basename(process.env.MEETINGS_CHROME_PROFILE))
if (process.env.FINISH) { console.log(JSON.stringify({ month: '2026-12', count: 0, meetings: [] })); process.exit(0) }
if (process.env.DUO) process.stderr.write('__HRS_DUO_ACTION_REQUIRED__\\n')
`
async function calendar(env: Record<string, string> = {}) {
  const said = path.join(dir, 'said.txt'), handlers: Record<string, (event: unknown, value?: unknown) => Promise<unknown>> = {}
  await writeFile(said, ''); await writeFile(path.join(dir, 'script.cjs'), SCRIPT)
  const sender = Object.assign(new EventEmitter(), { id: 1, isDestroyed: () => false, send(channel: string) { this.emit('said', channel) } })
  const real = createRequire(path.resolve('package.json')), exports: { registerMeetingsIpc?: () => void; calendarUserChanged?: (user: string) => Promise<void> } = {}
  const parts: Record<string, unknown> = {
    electron: { app: { getPath: () => dir }, ipcMain: { handle: (name: string, answer: (typeof handlers)[string]) => { handlers[name] = answer } } },
    pythonRuntime: { resolvePythonRunner: () => ({ bin: process.execPath, args: [path.join(dir, 'script.cjs')] }) },
    'app/preferences': { calendarPassword: async () => 'invented-password' }
  }
  new Function('require', 'exports', code)((name: string) => parts[standIns.find(part => name.endsWith(part)) ?? ''] ?? real(name), exports)
  exports.registerMeetingsIpc!()
  const set = (values: Record<string, string>) => { for (const name of ['FINISH', 'DUO']) delete process.env[name]; Object.assign(process.env, { SAID: said, ...values }) }
  set(env)
  return {
    sender, set,
    run: (username = 'dana@example.invalid') => handlers['meetings:run']({ sender }, { browser: 'chrome', month: '2026-12', username, password: null }),
    change: (username: string) => exports.calendarUserChanged!(username),
    cancel: () => handlers['meetings:cancel']({ sender }),
    choose: () => handlers['meetings:duo-action']({ sender }, { action: 'push', passcode: null }),
    said: async () => (await readFile(said, 'utf8')).split('\n').filter(Boolean)
  }
}
const profile = 'meetings-chrome-profile'

test('Cancel asks the calendar script to close its browser, and the next sync starts after that', async () => {
  const sync = await calendar()
  const first = sync.run().then(() => 'finished', (error: Error) => error.message)
  await expect.poll(sync.said).toEqual([expect.stringMatching(/^started /)])
  await expect(sync.run()).rejects.toThrow('already running')
  expect(await sync.cancel()).toBe(true)
  expect(await first).toBe('Meeting sync cancelled.')
  // Its browser is still closing. A second one with the same profile would fail.
  await expect(sync.run()).rejects.toThrow('already running')
  await expect.poll(async () => (await sync.said()).at(-1), { timeout: 4000 }).toBe('closed')
  sync.set({ FINISH: '1' })
  await expect.poll(() => sync.run().then(() => 'finished', (error: Error) => error.message)).toBe('finished')
  expect(await sync.cancel()).toBe(false)
})

test('Cancel in the first moment of a sync, and Cancel at the question how to approve the sign-in', async () => {
  const sync = await calendar({ DUO: '1' })
  const early = sync.run().then(() => 'finished', (error: Error) => error.message)
  expect(await sync.cancel()).toBe(true)
  expect(await early).toBe('Meeting sync cancelled.')
  expect(await sync.said()).toEqual([])
  const asked = new Promise(done => sync.sender.on('said', channel => { if (channel === 'meetings:duo-action-required') done(true) }))
  const later = sync.run().then(() => 'finished', (error: Error) => error.message)
  await asked
  await sync.cancel()
  expect(await later).toBe('Meeting sync cancelled.')
  // Nothing was chosen for the user.
  await expect(sync.choose()).rejects.toThrow('no pending DUO')
  await expect.poll(sync.said, { timeout: 4000 }).toEqual([expect.stringMatching(/^started /), 'closed'])
})

test('a browser that a crash left behind is ended before the next sync, and only that one', async () => {
  test.skip(process.platform === 'win32', 'Windows is asked with PowerShell; the choice is tested below.')
  const sync = await calendar({ FINISH: '1' }), started: ChildProcess[] = []
  const program = (folder: string) => {
    started.push(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', '--headless=new', '--user-data-dir=' + folder, '--lang=en'], { stdio: 'ignore' }))
    return started.at(-1)!
  }
  try {
    await sync.run()
    const folder = path.join(dir, (await sync.said())[0].replace('started ', ''))
    expect(path.basename(folder)).toMatch(new RegExp('^' + profile))
    await mkdir(folder, { recursive: true })
    const left = program(folder), users = program(path.join(dir, 'Chrome')), alike = program(folder + '-2')
    // Without the lock nobody holds the folder, and nothing is looked for.
    await sync.run()
    expect(left.signalCode).toBeNull()
    await symlink('another-computer-name-1', path.join(folder, 'SingletonLock'))
    await sync.run()
    expect([left.signalCode, users.signalCode, alike.signalCode]).toEqual(['SIGTERM', null, null])
    await expect(readFile(path.join(folder, 'SingletonLock'))).rejects.toThrow('ENOENT')
  } finally { started.forEach(child => child.kill('SIGKILL')) }
})

test('every Microsoft user has a browser folder of their own, and it goes when somebody else or nobody is saved', async () => {
  const sync = await calendar({ FINISH: '1' }), folder = (user: string) => path.basename(calendarProfile(dir, user))
  const [dana, noam] = ['dana@example.invalid', 'noam@example.invalid'].map(folder)
  const left = async () => (await readdir(dir)).filter(name => name.startsWith(profile))
  expect(dana).not.toBe(noam)
  expect(folder(' Dana@Example.invalid')).toBe(dana)
  expect(dana).toMatch(/^meetings-chrome-profile-[0-9a-f]{16}$/)
  // Version 1.0.30 had one folder for everybody. The calendar script finds out whether the user of today signed in there.
  await mkdir(path.join(dir, profile, 'Default'), { recursive: true })
  await mkdir(path.join(dir, 'Chrome'))
  await sync.run()
  expect(await sync.said()).toEqual(['started ' + dana])
  expect(await left()).toEqual([dana])
  expect(await readdir(path.join(dir, dana))).toEqual(['Default'])
  await sync.change('noam@example.invalid')
  expect(await left()).toEqual([])
  // A folder that could not be removed then goes with the next sync, and is never used for somebody else.
  await mkdir(path.join(dir, dana)); await mkdir(path.join(dir, profile))
  await sync.run('noam@example.invalid')
  expect((await sync.said()).at(-1)).toBe('started ' + noam)
  await mkdir(path.join(dir, noam), { recursive: true })
  await sync.run('noam@example.invalid')
  expect(await left()).toEqual([noam])
  await sync.change('Noam@example.invalid')
  expect(await left()).toEqual([noam])
  await sync.change('')
  expect(await left()).toEqual([])
  expect(await readdir(dir)).toContain('Chrome')
})

test('Disconnect during a sync ends it before the folder is removed', async () => {
  const sync = await calendar()
  const running = sync.run().then(() => 'finished', (error: Error) => error.message)
  await expect.poll(sync.said).toHaveLength(1)
  const folder = calendarProfile(dir, 'dana@example.invalid')
  await mkdir(folder, { recursive: true })
  await sync.change('')
  expect(await running).toBe('Meeting sync cancelled.')
  expect((await sync.said()).at(-1)).toBe('closed')
  await expect(readdir(folder)).rejects.toThrow('ENOENT')
})

test('our browser is known by the profile folder in its own command line, on both systems', () => {
  const folder = '/Users/dana/Library/Application Support/hrs-desktop/meetings-chrome-profile'
  expect(browsersOf(folder, [
    '  501     1 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '  502   501 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper --type=renderer --user-data-dir=/Users/dana/Library/Application Support/Google/Chrome',
    '  600     1 /Users/dana/.cache/selenium/chromedriver/mac-arm64/159.0.1.2/chromedriver --port=50001',
    `  601   600 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --headless=new --user-data-dir=${folder} --window-size=1280,900`,
    `  602   601 /Applications/Google Chrome.app/Contents/Frameworks/Google Chrome Helper --type=gpu-process --user-data-dir=${folder}`,
    '  700     1 /usr/local/bin/chromedriver --port=50002',
    `  701   700 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=${folder}-0123456789abcdef about:blank`,
    ''
  ].join('\n'), false)).toEqual([600, 601, 602])
  const windows = 'C:\\Users\\דנה\\AppData\\Roaming\\hrs-desktop\\meetings-chrome-profile'
  expect(browsersOf(windows, [
    '10 4 "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
    '20 4 C:\\Users\\דנה\\.cache\\selenium\\chromedriver\\win64\\159.0.1.2\\chromedriver.exe --port=50001',
    `21 20 "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --headless=new --user-data-dir="${windows.toLowerCase()}" --flag`,
    `22 21 "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --type=renderer "--user-data-dir=${windows}" /prefetch:1`,
    `30 4 "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe" --user-data-dir="${windows}2"`
  ].join('\r\n'), true)).toEqual([20, 21, 22])
})
