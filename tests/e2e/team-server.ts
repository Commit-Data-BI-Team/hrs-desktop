// The real electron/ipc/supabase.ts with the real supabase-js, without Electron: an invented team server answers its
// requests, a small map is the Keychain, and the clock moves only when a test moves it.
import { build } from 'esbuild'
import path from 'node:path'
import { createRequire } from 'node:module'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function makeClock(start: string) {
  let now = Date.parse(start), last = 0
  const timers = new Map<number, { at: number; run: () => void; every?: number }>()
  const add = (run: (...args: unknown[]) => void, ms: number, args: unknown[], every?: number) => {
    timers.set(++last, { at: now + Math.max(0, ms || 0), run: () => run(...args), every })
    // Node's own timers can be asked not to keep the process alive.
    const id = last, handle = { unref: () => handle, ref: () => handle, [Symbol.toPrimitive]: () => id }
    return handle
  }
  const clear = (handle: unknown) => { if (handle) timers.delete(Number(handle)) }
  /** Everything that is ready without waiting for the clock. */
  const settle = async () => { for (let turn = 0; turn < 12; turn++) await new Promise(done => setImmediate(done)) }
  class ClockDate extends Date {
    constructor(...args: unknown[]) { super(...(args.length ? args : [now]) as [number]) }
    static now() { return now }
  }
  return {
    Date: ClockDate, now: () => now, settle,
    setTimeout: (run: () => void, ms = 0, ...args: unknown[]) => add(run, ms, args),
    setInterval: (run: () => void, ms = 0, ...args: unknown[]) => add(run, ms, args, Math.max(1, ms)),
    clearTimeout: clear, clearInterval: clear,
    async pass(seconds: number) {
      const end = now + Math.max(0, seconds) * 1000
      await settle()
      for (;;) {
        const [id, timer] = [...timers].filter(([, item]) => item.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0] ?? []
        if (!timer) break
        now = Math.max(now, timer.at)
        if (timer.every) timer.at = now + timer.every
        else timers.delete(id as number)
        timer.run()
        await settle()
      }
      now = end
      await settle()
    }
  }
}
type Clock = ReturnType<typeof makeClock>

export type Account = { id: string; email: string; password: string; employee_id: number; display_name: string; role: 'employee' | 'manager' }
export const DANA: Account = { id: '00000000-0000-4000-8000-0000000000aa', email: 'dana@example.invalid', password: 'invented-1', employee_id: 44, display_name: 'Dana Example', role: 'employee' }
export const NOAM: Account = { id: '00000000-0000-4000-8000-0000000000bb', email: 'noam@example.invalid', password: 'invented-2', employee_id: 45, display_name: 'Noam Example', role: 'manager' }
export const TASK = {
  id: '00000000-0000-4000-8000-000000000701', customer: 'Acme Labs', project: 'Website revamp', original_hrs_task_id: 101, original_hrs_task_name: 'Design sync',
  jira_issue_key: 'DEMO-7', name: 'Launch page', planned_seconds: null, capped_seconds: null, status: 'in_progress', notes: null, assigned_employee_ids: [],
  created_by: NOAM.id, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', archived_at: null
}

/** What the team server says instead of its answer: nothing at all, never, only the beginning, or another answer. */
export type Trouble = 'offline' | 'silent' | 'stuck' | (() => Response | Promise<Response>)
export function makeTeam(clock: Clock, accounts: Account[] = [DANA, NOAM]) {
  const sessions = new Map<string, { account: Account; session: string }>(), ended = new Set<string>()
  let count = 0
  const team = {
    calls: [] as string[], tasks: [TASK] as Record<string, unknown>[], budgets: [] as Record<string, unknown>[],
    /** Asked with "METHOD /path?query" before every answer. */
    trouble: null as null | Trouble | ((call: string) => Trouble | null | undefined),
    /** Tokens as this server gives them. */
    signIn(account: Account, session = `session-${++count}`) {
      const refresh_token = `refresh-${++count}`, at = Math.round(clock.now() / 1000)
      sessions.set(refresh_token, { account, session })
      const access_token = [{ alg: 'HS256', typ: 'JWT' }, { sub: account.id, email: account.email, role: 'authenticated', session_id: session, iat: at, exp: at + 3600, n: count }, 'x'].map(encoded).join('.')
      return { access_token, token_type: 'bearer', expires_in: 3600, expires_at: at + 3600, refresh_token, user: userOf(account) }
    },
    sessionsOf: (account: Account) => new Set([...sessions.values()].filter(item => item.account === account && !ended.has(item.session)).map(item => item.session)).size,
    end: (account: Account) => { for (const item of sessions.values()) if (item.account === account) ended.add(item.session) },
    async fetch(input: unknown, init: RequestInit = {}) {
      const url = new URL(String((input as Request).url ?? input)), call = `${init.method ?? 'GET'} ${url.pathname}${url.search}`
      team.calls.push(call)
      const trouble = typeof team.trouble === 'function' && team.trouble.length ? (team.trouble as (call: string) => Trouble | null | undefined)(call) : team.trouble as Trouble | null
      if (trouble === 'offline') throw new TypeError('fetch failed')
      if (trouble === 'silent') return new Promise<Response>((_done, fail) => init.signal?.addEventListener('abort', () => fail(init.signal?.reason)))
      if (trouble === 'stuck') {
        const start = (body: ReadableStreamDefaultController) => {
          body.enqueue(new TextEncoder().encode('[{"id":'))
          init.signal?.addEventListener('abort', () => body.error(init.signal?.reason))
        }
        return new Response(new ReadableStream({ start }), { headers: { 'content-type': 'application/json' } })
      }
      if (trouble) return trouble()
      const bearer = new Headers(init.headers).get('authorization')?.replace(/^Bearer /, '') ?? ''
      const claims = bearer.split('.').length === 3 ? JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString()) : null
      const who = accounts.find(account => account.id === claims?.sub)
      const refused = (status: number, code: string, message: string) => json({ code, message }, status, { 'x-supabase-api-version': '2024-01-01' })
      if (url.pathname === '/auth/v1/token') {
        const body = JSON.parse(String(init.body))
        if (url.searchParams.get('grant_type') === 'password') {
          const account = accounts.find(item => item.email === body.email && item.password === body.password)
          return account ? json(team.signIn(account)) : refused(400, 'invalid_credentials', 'Invalid login credentials')
        }
        const known = sessions.get(body.refresh_token)
        if (!known || ended.has(known.session)) return refused(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found')
        return json(team.signIn(known.account, known.session))
      }
      if (url.pathname.startsWith('/auth/v1/')) {
        if (!who || claims.exp * 1000 <= clock.now()) return refused(401, 'bad_jwt', 'invalid JWT: token is expired')
        if (ended.has(claims.session_id)) return refused(403, 'session_not_found', 'Session from session_id claim in JWT does not exist')
        if (url.pathname === '/auth/v1/user') return json(userOf(who))
        if (url.pathname === '/auth/v1/logout') {
          if (url.searchParams.get('scope') === 'local') ended.add(claims.session_id)
          else team.end(who)
          return new Response(null, { status: 204 })
        }
      }
      if (!who) return json({ message: 'JWT expired', code: 'PGRST301' }, 401)
      const rows = url.pathname === '/rest/v1/profiles' ? accounts.filter(account => `eq.${account.id}` === url.searchParams.get('id')).map(({ password: _password, ...profile }) => profile)
        : url.pathname === '/rest/v1/shared_fictive_tasks' ? team.tasks : url.pathname === '/rest/v1/shared_project_hour_budgets' ? team.budgets : []
      return json(rows, 200, { 'content-range': `0-${rows.length}/${rows.length}` })
    }
  }
  return team
}
const userOf = (account: Account) => ({ id: account.id, aud: 'authenticated', role: 'authenticated', email: account.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' })
type Team = ReturnType<typeof makeTeam>

const root = path.resolve('.')
let bundled: Promise<string> | null = null
// The bundle gets its stand-ins from startTeamData and these pieces of Node. The real Keychain and the network stay out of reach.
const OUTSIDE = ['electron', 'electron-store', 'invented-keychain'], BUILT_IN = /^(?:node:)?(?:crypto|stream|url|querystring|zlib|events|buffer|util|path)$/, NETWORK = /^(?:node:)?(?:http|https|net|tls)$/
const bundle = () => (bundled ??= build({
  entryPoints: [path.join(root, 'electron/ipc/supabase.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', target: 'node20', logLevel: 'silent',
  // An import() that is left in the text would be answered by Node itself, with the real module.
  external: OUTSIDE, supported: { 'dynamic-import': false },
  plugins: [{ name: 'invented', setup: plugin => {
    plugin.onResolve({ filter: /^keytar$/ }, () => ({ path: 'invented-keychain', external: true }))
    // HRS itself has no part in this: only who is signed in there is asked.
    plugin.onLoad({ filter: /electron[\\/]ipc[\\/]hrs\.ts$/ }, () => ({ loader: 'ts', contents: `import { ipcMain } from 'electron'
      export const getHrsSessionLogin = async () => (ipcMain as any).hrsLogin, getHrsSessionKey = async () => 'invented-hrs', assertFirstManagerEligibility = async () => { throw Error('not eligible') }` }))
    plugin.onLoad({ filter: /confirmationServer\.ts$/ }, () => ({ loader: 'ts', contents:
      `export const SUPABASE_CONFIRMATION_REDIRECT_URL = 'http://localhost:3000'; export async function ensureSupabaseConfirmationServer() { return true }` }))
  } }]
}).then(made => {
  const text = made.outputFiles[0].text
  if (/\bimport\s*\(/.test(text.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')) || /require\(["']keytar["']\)/.test(text)) throw new Error('The bench could reach the real Keychain. Nothing was started.')
  return text
}))

/** What a computer keeps while the app is closed. */
export const makeComputer = () => ({ secrets: new Map<string, string>(), files: {} as Record<string, Record<string, unknown>>, /** Seconds until the Keychain has deleted something. */ deleting: 0 })
type Computer = ReturnType<typeof makeComputer>
const SIGN_IN = 'hrs-desktop-supabase|session'
export const storedSignIn = (computer: Computer) => computer.secrets.get(SIGN_IN) ?? null

/** Starts the app's team data on a computer. A second start on the same computer is a restart. */
export async function startTeamData(team: Team, clock: Clock, { computer = makeComputer(), account = undefined as Account | undefined, login = null as string | null } = {}) {
  if (account) {
    const { access_token, refresh_token, expires_at } = team.signIn(account)
    computer.secrets.set(SIGN_IN, JSON.stringify({ access_token, refresh_token, expires_at }))
  }
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const electron = { app: { isPackaged: true, getPath: () => '/invented' }, ipcMain: { handle: (name: string, run: (...args: unknown[]) => unknown) => handlers.set(name, run), hrsLogin: login }, safeStorage: { isEncryptionAvailable: () => false } }
  class Store {
    name: string
    constructor(options: { name?: string } = {}) { this.name = options.name ?? 'config'; computer.files[this.name] ??= {} }
    get(key: string) { return structuredClone(computer.files[this.name][key]) }
    set(key: string, value: unknown) { computer.files[this.name][key] = structuredClone(value) }
    has(key: string) { return key in computer.files[this.name] }
    delete(key: string) { delete computer.files[this.name][key] }
    clear() { computer.files[this.name] = {} }
  }
  const keytar = {
    getPassword: async (service: string, user: string) => computer.secrets.get(`${service}|${user}`) ?? null,
    setPassword: async (service: string, user: string, value: string) => { computer.secrets.set(`${service}|${user}`, value) },
    deletePassword: async (service: string, user: string) => {
      if (computer.deleting) await new Promise<void>(done => { clock.setTimeout(done, computer.deleting * 1000) })
      return computer.secrets.delete(`${service}|${user}`)
    }
  }
  const real = createRequire(path.join(root, 'package.json')), module = { exports: {} as { registerSupabaseIpc: () => void } }
  // A damaged settings file is put aside with renameSync (electron/utils/settingsFile.ts). The settings of the bench are no files.
  const files = { renameSync: () => { throw new Error('The bench has no files.') } }
  const given: Record<string, unknown> = { electron, 'electron-store': Object.assign(Store, { default: Store }), 'invented-keychain': keytar, 'node:fs': files }
  const load = (name: string) => {
    if (name in given) return given[name]
    if (NETWORK.test(name)) return {}
    if (BUILT_IN.test(name)) return real(name)
    throw new Error(`${name} is not part of the bench`)
  }
  const quiet = { ...console, error: () => {}, warn: () => {} }
  new Function('module', 'exports', 'require', 'fetch', 'Date', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'console', await bundle())(
    module, module.exports, load, team.fetch, clock.Date, clock.setTimeout, clock.setInterval, clock.clearTimeout, clock.clearInterval, quiet)
  module.exports.registerSupabaseIpc()
  return {
    computer,
    hrsLogin: (name: string | null) => { electron.ipcMain.hrsLogin = name },
    /** The answer as the window gets it. Electron passes only the message of an error. */
    ask: async (name: string, ...args: unknown[]): Promise<any> => handlers.get(name)!({}, ...args),
    /** The same, while the clock runs until there is an answer. `seconds` says how long it took. */
    async wait(name: string, ...args: unknown[]): Promise<{ value?: any; error?: string; seconds: number }> {
      const from = clock.now()
      let answer: { value?: any; error?: string } | null = null
      void Promise.resolve().then(() => handlers.get(name)!({}, ...args)).then(value => { answer = { value } }, error => { answer = { error: error instanceof Error ? error.message : String(error) } })
      for (await clock.settle(); !answer && clock.now() - from < 600_000;) await clock.pass(0.5)
      return { ...(answer ?? { error: 'no answer in ten minutes' }), seconds: (clock.now() - from) / 1000 }
    }
  }
}
