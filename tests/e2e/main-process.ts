import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

// A module of the main process on its own: Electron, the keychain, the stores and the network are stand-ins,
// so the parts that HRS_E2E switches off run here for real and nothing leaves this process.

const need = createRequire(path.resolve('package.json'))
export const ORIGIN = 'https://hrs.comm-it.co.il'
type Hrs = (path: string, body?: any) => Response | Promise<Response>

/** electron/<entry>.ts as it is, with its own imports. Several that share their memory come as one. */
function bundle(entries: string[]): string {
  const { buildSync } = need('esbuild')
  const code: string = buildSync({
    stdin: { contents: entries.map(entry => `export * from './${entry}'`).join('\n'), resolveDir: path.resolve('electron'), loader: 'ts' }, bundle: true, write: false, platform: 'node', format: 'cjs', target: 'node20',
    external: ['electron', 'electron-store', 'keytar'], logLevel: 'error', define: { 'import.meta.url': '"file:///app/main.js"' },
    // An import() that stays one is answered by Node and not by the stand-ins below: keytar would open the real keychain.
    supported: { 'dynamic-import': false }
  }).outputFiles[0].text
  if (/^(?!\s*\/\/).*\bimport\(/m.test(code)) throw Error('This module could reach the real keychain.')
  return code
}

export type World = {
  /** Answers for HRS. The path comes with its query. */
  hrs: Hrs
  /** The page behind an address in a hidden window, and the key that stands on it. */
  key: string | null
  user: string
  stores: Record<string, Record<string, unknown>>
  electron: Record<string, unknown>
  keychain: Record<string, unknown>
  /** For a module that talks to other services than HRS. */
  fetch?: typeof fetch
  env?: Record<string, string>
  /** The system that it runs on. */
  platform?: NodeJS.Platform
  /** Stand-ins for modules of Node, by their name. */
  modules?: Record<string, unknown>
}

export function mainProcess(entry: string | string[], world: Partial<World> = {}) {
  const handlers = new Map<string, (...args: any[]) => unknown>()
  const it: World = { hrs: () => { throw Error('Unexpected request') }, key: 'invented-key-0123456789', user: 'one', stores: {}, electron: {}, keychain: {}, ...world }
  class Store {
    state: Record<string, unknown>
    constructor({ name, defaults = {} }: { name: string; defaults?: Record<string, unknown> }) { this.state = it.stores[name] ??= structuredClone(defaults) }
    get(key: string, instead?: unknown) { return structuredClone(this.state[key] ?? instead) }
    has(key: string) { return Object.hasOwn(this.state, key) }
    set(key: string | Record<string, unknown>, value?: unknown) { Object.assign(this.state, structuredClone(typeof key === 'string' ? { [key]: value } : key)) }
    delete(key: string) { delete this.state[key] }
  }
  const electron = {
    app: { isPackaged: true, getPath: () => '/app', on() {} },
    ipcMain: { handle: (name: string, fn: (...args: any[]) => unknown) => { handlers.set(name, fn) }, removeHandler: (name: string) => { handlers.delete(name) } },
    session: { fromPartition: () => ({ cookies: { get: async () => (it.user ? [{ name: 'sessionid', value: 'session-of-' + it.user }] : []), remove: async (url: string, name: string) => { if (url === ORIGIN + '/api/' && name === 'sessionid') it.user = '' } } }) },
    powerMonitor: { getSystemIdleState: () => 'active' },
    safeStorage: { isEncryptionAvailable: () => false },
    BrowserWindow: class {
      webContents = Object.assign(new EventEmitter(), { getURL: () => ORIGIN + '/admin/', executeJavaScript: async () => it.key })
      async loadURL() { this.webContents.emit('did-finish-load') }
      close() {}
    },
    ...it.electron
  }
  const secrets = new Map<string, string>()
  const keytar = {
    getPassword: async (service: string, user: string) => secrets.get(service + user) ?? null,
    setPassword: async (service: string, user: string, value: string) => { secrets.set(service + user, value) },
    deletePassword: async (service: string, user: string) => secrets.delete(service + user),
    ...it.keychain
  }
  const module = { exports: {} as any }
  const load = (name: string) => name === 'electron' ? electron : name === 'electron-store' ? Store : name === 'keytar' ? keytar : it.modules?.[name] ?? need(name)
  const fetch = it.fetch ?? (async (url: string, init?: { body?: string }) => it.hrs(String(url).replace(ORIGIN, ''), init?.body && JSON.parse(init.body)))
  // Limits of half a minute pass in half a second.
  const soon = (fn: () => void, ms = 0, ...rest: unknown[]) => setTimeout(fn, ms / 60, ...rest)
  new Function('module', 'exports', 'require', 'process', 'fetch', 'setTimeout', 'console', bundle([entry].flat()))(
    module, module.exports, load, { env: it.env ?? {}, platform: it.platform ?? process.platform, cwd: () => '/app' }, fetch, soon, { log() {}, warn() {}, error() {}, info() {} })
  const news: unknown[][] = [], sender = { id: 1, isDestroyed: () => false, send: (...message: unknown[]) => { news.push(structuredClone(message)) } }
  return {
    world: it, exports: module.exports, secrets,
    /** The page: what is sent to it by itself, and what it would get. */
    sender, news,
    invoke: async (name: string, ...args: unknown[]) => handlers.get(name)!({ sender }, ...args) as any
  }
}

export const page = (status: number, html = '<html><body>' + status + '</body></html>') =>
  new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })

/** A page of HRS in its sign-in window: what stands on it, or the network error instead of it. A mute page never tells what the script did,
    and a slow one needs so many seconds until everything that belongs to it is there. */
type HrsPage = { has?: 'login' | 'code' | 'nothing'; status?: number; path?: string; fails?: number; mute?: boolean; slow?: number }
type Form = { username: string; password: string }

/** The sign-in window of electron/main.ts. `hrs` answers the first address (no form) and every form that is sent. The time passes only with pass(). */
export function signInWindow(hrs: (form: Form | null, after: (seconds: number) => Promise<void>) => HrsPage | Promise<HrsPage>) {
  const ts = need('typescript')
  const source = ts.createSourceFile('main.ts', readFileSync('electron/main.ts', 'utf8'), ts.ScriptTarget.Latest, true)
  const code = source.statements.filter((part: any) => ts.isFunctionDeclaration(part) && part.name?.text === 'openLoginWindow').map((part: any) => part.getText(source)).join('\n')
  const sent: Form[] = [], windows: Window[] = []
  let signedIn = false, now = 1_000_000, turn = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  const later = (fn: () => void, ms = 0) => { timers.set(++turn, { at: now + ms, fn }); return turn }
  const after = (seconds: number) => new Promise<void>(done => later(done, seconds * 1000))
  class Window extends EventEmitter {
    visible: boolean
    gone = false
    url = ''
    page: HrsPage = {}
    webContents = Object.assign(new EventEmitter(), {
      getURL: () => this.url,
      executeJavaScript: async (script: string) => {
        const login = this.page.has === 'login', other = this.page.has === 'code'
        const form = { action: ORIGIN + '/admin/login/', submit: () => { const typed = { username: user.value, password: pass.value }; sent.push(typed); this.go(typed).catch(() => {}) } }
        const user = { value: '', form }, pass = { value: '', form }
        const document = { querySelector: (what: string) => /username/.test(what) ? (login ? user : null) : /password/.test(what) ? (login ? pass : null) : other ? {} : null }
        const done = new Function('document', 'location', 'URL', 'return ' + script)(document, new URL(this.url), URL)
        return this.page.mute ? new Promise(() => {}) : done
      }
    })
    constructor(options: { show?: boolean }) { super(); this.visible = options.show !== false; windows.push(this) }
    async go(form: Form | null) {
      const page = await hrs(form, after)
      if (this.gone) return
      if (page.fails) {
        this.webContents.emit('did-fail-load', {}, page.fails, '', ORIGIN + '/admin/login/', true)
        throw Error('failed ' + page.fails)
      }
      this.turnTo(page)
    }
    turnTo(page: HrsPage) {
      this.page = page
      this.url = ORIGIN + (page.path ?? '/admin/login/')
      this.webContents.emit('did-navigate', {}, this.url, page.status ?? 200, '')
      const complete = () => { if (!this.gone && this.page === page) this.webContents.emit('did-finish-load') }
      if (page.slow) void after(page.slow).then(complete)
      else complete()
    }
    loadURL() { return this.go(null) }
    show() { this.visible = true }
    focus() {}
    isDestroyed() { return this.gone }
    close() { if (!this.gone) { this.gone = true; this.emit('closed') } }
  }
  const openLoginWindow = new Function('BrowserWindow', 'session', 'setTimeout', 'clearTimeout', 'Date', `
    let activeLoginWindow = null, activeLoginPromise = null, activeAutoLogin = null
    const iconPath = '', fs = { existsSync: () => false }, logInfo = () => {}, logWarn = () => {}
    const fitWindowSizeToDisplay = (width, height) => ({ width, height }), enforceWindowedMode = () => {}
    ${ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}
    return openLoginWindow
  `)(Window, { fromPartition: () => ({ cookies: { get: async () => (signedIn ? [{ name: 'sessionid' }] : []) } }) }, later, (id: number) => timers.delete(id), { now: () => now })
  return {
    /** The forms that were sent to HRS, and the windows that were opened. */
    sent, windows,
    /** Opens the window as the app does. `end` tells what came of it: 'signed in', a reason, or null while it still waits. */
    open(how: 'by itself' | 'by hand') {
      const opened: { end: string | null } = { end: null }
      openLoginWindow(how === 'by itself' ? { username: 'dana@example.invalid', password: 'invented', autoSubmit: true } : {})
        .then(() => { opened.end = 'signed in' }, (error: Error) => { opened.end = error.message })
      return opened
    },
    async pass(seconds: number) {
      const end = now + seconds * 1000, settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate) }
      for (await settle(); ; await settle()) {
        const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        timers.delete(next[0])
        now = Math.max(now, next[1].at)
        next[1].fn()
      }
      now = end
    },
    /** HRS lets the person in, from whatever page is open. */
    enter() { signedIn = true; windows.at(-1)!.turnTo({ path: '/admin/' }) }
  }
}

type UpdateState = { state: string; message?: string; version?: string; changelog?: string[]; manualInstallRequired?: boolean; manualInstallUrl?: string }

/** The update check of electron/main.ts in a packaged app, from its start on. `github` answers the list of versions of the Mac, `feed` is
    what the updater of the app finds: a version, or an error. */
export async function updates(world: { platform: 'darwin' | 'win32'; installed: string; github?: () => Response; feed?: () => string }) {
  const ts = need('typescript')
  const source = ts.createSourceFile('main.ts', readFileSync('electron/main.ts', 'utf8'), ts.ScriptTarget.Latest, true)
  const names = new Set(['normalizeChangelog', 'formatUpdaterError', 'isMacSignatureValidationError', 'getManualMacInstallerUrl', 'needsFullInstaller', 'emitUpdaterError',
    'emitUpdateState', 'setUpdateDisabled', 'checkForUpdatesNow', 'checkForUpdatesOnOpen', 'setupAutoUpdater', 'UPDATE_CHECK_INTERVAL_MS', 'UPDATE_OPEN_INTERVAL_MS',
    'DEFAULT_GITHUB_UPDATE_OWNER', 'DEFAULT_GITHUB_UPDATE_REPO', 'publicMacCatalog', 'downloadStarted', 'updateCheckTimer', 'updaterConfigured', 'latestUpdateState',
    'appUpdater', 'updateCheckInFlight', 'updaterSetupPromise', 'updateCheckedAt'])
  const parts: string[] = source.statements.filter((part: any) => names.has(part.name?.text) || part.declarationList?.declarations.some((one: any) => names.has(one.name.text)))
    .map((part: any) => part.getText(source))
  // What the page asks for by its name.
  const find = (part: any) => {
    if (ts.isCallExpression(part) && part.expression.getText(source) === 'ipcMain.handle' && part.arguments[0].text === 'app:checkForUpdates') parts.push(`const press = ${part.arguments[1].getText(source)}`)
    ts.forEachChild(part, find)
  }
  find(source)
  const asked = { github: 0, feed: 0 }, states: UpdateState[] = []
  let now = Date.parse('2026-12-23T08:00:00Z')
  const releases = mainProcess('macReleaseDiscovery', { hrs: () => { asked.github++; return world.github!() } }).exports
  const native = Object.assign(new EventEmitter(), {
    autoDownload: false, autoInstallOnAppQuit: false, setFeedURL() {}, quitAndInstall() {}, async downloadUpdate() {},
    // As electron-updater does it: a check that fails is an event and a rejection.
    async checkForUpdates() {
      asked.feed++
      native.emit('checking-for-update')
      try {
        await new Promise(setImmediate)
        const version = world.feed!()
        native.emit(version === world.installed ? 'update-not-available' : 'update-available', { version, releaseNotes: '- News of ' + version })
        return { version }
      } catch (error) {
        native.emit('error', error)
        throw error
      }
    }
  })
  const publish = [{ provider: 'github', owner: releases.RELEASE_OWNER, repo: releases.RELEASE_REPO }]
  const main = new Function('releases', 'native', 'app', 'process', 'fs', 'path', 'Date', 'setInterval', 'trayWindow', `
    const { ${Object.keys(releases).join(', ')} } = releases
    const logInfo = () => {}, logWarn = () => {}, logError = () => {}, redactLogText = text => text
    const reportsWindow = null, settingsWindow = null, meetingsWindow = null, floatingWindow = null
    const ensureUpdaterLoaded = async () => { appUpdater = native; return true }
    ${ts.transpileModule(parts.join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}
    return { start: setupAutoUpdater, open: () => checkForUpdatesOnOpen('tray'), later: () => checkForUpdatesNow(), press, state: () => latestUpdateState }
  `)(releases, native, { isPackaged: true, getVersion: () => world.installed, getAppPath: () => '/app' },
    { platform: world.platform, arch: 'arm64', env: {}, resourcesPath: '/app' }, { existsSync: () => false, readFileSync: () => JSON.stringify({ build: { publish } }) }, path,
    { now: () => now }, () => 0, { isDestroyed: () => false, webContents: { send: (_name: string, state: UpdateState) => states.push(state) } })
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate) }
  await main.start()
  await settle()
  return {
    asked, states, settle,
    now: () => main.state() as UpdateState,
    /** Somebody opens the window, so many minutes later. */
    async open(minutes: number) { now += minutes * 60_000; await main.open(); await settle() },
    /** The check of every six hours. */
    async later() { now += 6 * 60 * 60_000; await main.later(); await settle() },
    /** "Check now". */
    async press() { await main.press(); await settle() }
  }
}
