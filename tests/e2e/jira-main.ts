import type { ElectronApplication } from 'playwright'
import { build } from 'vite'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import path from 'node:path'

// The real electron/ipc/jira.ts in the process of a test. Electron, the Keychain and the settings are small stand-ins,
// and every request goes to the Jira that the test gives. All names are invented.
export const SITE = 'https://jira.example.invalid'
export const EMAIL = 'dana@example.invalid'
export type FakeJira = (url: URL, options: RequestInit) => unknown

/** What Jira answers. The body of a refusal is what the real one sends: JSON, or the page of a server. */
export const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

const code = new Map<string, Promise<string>>()
const compile = async (entry: string) => {
  const made = await build({
    configFile: false, logLevel: 'silent',
    build: {
      ssr: path.resolve(entry), write: false, minify: false, target: 'node20',
      rollupOptions: { output: { format: 'cjs', dynamicImportInCjs: false } }
    }
  })
  const text = (Array.isArray(made) ? made : [made]).flatMap(part => ('output' in part ? part.output : []))
    .map(file => (file.type === 'chunk' ? file.code : '')).join('\n')
  // What the module loads goes through the stand-ins below. An import of its own would reach the real Keychain.
  if (/\bimport\(/.test(text)) throw Error('The module loads something that the test does not stand in for.')
  return text
}
/** One module of the main process. What it loads comes from `stand` first. */
export async function loadMain<T>(entry: string, stand: Record<string, unknown>, fetch?: unknown) {
  if (!code.has(entry)) code.set(entry, compile(entry))
  const real = createRequire(path.resolve('package.json')), module = { exports: {} as T }
  new Function('module', 'exports', 'require', 'fetch', await code.get(entry)!)(module, module.exports, (name: string) => stand[name] ?? real(name), fetch)
  return module.exports
}

/** `more`: what else the module loads from a stand-in, such as the client of the team data. */
export async function jiraMain(jira: FakeJira, { token = 'invented-token' as string | null, more = {} as Record<string, unknown> } = {}) {
  const handlers = new Map<string, (...args: unknown[]) => unknown>()
  const stores: Record<string, Record<string, unknown>> = { 'jira-config': { baseUrl: SITE, email: EMAIL } }
  const secrets = new Map(token ? [[`${SITE}:${EMAIL}`, token]] : [])
  /** Every request, as "GET /rest/…?…". */
  const asked: string[] = []
  class Store {
    name: string
    constructor({ name = 'config' } = {}) { this.name = name; stores[name] ??= {} }
    get(key: string) { return structuredClone(stores[this.name][key]) }
    set(key: string, value: unknown) { stores[this.name][key] = structuredClone(value) }
    delete(key: string) { delete stores[this.name][key] }
    has(key: string) { return key in stores[this.name] }
    clear() { stores[this.name] = {} }
  }
  const stand: Record<string, unknown> = {
    electron: {
      app: { isPackaged: true, getPath: () => '/nowhere', getVersion: () => '0.0.0', on() {} }, shell: {}, dialog: {}, nativeImage: {},
      BrowserWindow: class {}, safeStorage: { isEncryptionAvailable: () => false },
      ipcMain: { handle: (name: string, handler: (...args: unknown[]) => unknown) => { handlers.set(name, handler) }, removeHandler() {}, on() {} }
    },
    'electron-store': Store,
    keytar: {
      getPassword: async (_service: string, user: string) => secrets.get(user) ?? null,
      setPassword: async (_service: string, user: string, value: string) => { secrets.set(user, value) },
      deletePassword: async (_service: string, user: string) => secrets.delete(user)
    },
    ...more
  }
  const ask = async (address: string, options: RequestInit = {}) => {
    const url = new URL(address)
    asked.push(`${options.method ?? 'GET'} ${url.pathname}${url.search}`)
    const result = await jira(url, options)
    return result instanceof Response ? result : answer(result)
  }
  const { registerJiraIpc } = await loadMain<{ registerJiraIpc: () => void }>('electron/ipc/jira.ts', stand, ask)
  registerJiraIpc()
  return {
    /** Calls one handler as the window does. */
    call: async <T = any>(name: string, ...args: unknown[]) => (await handlers.get(name)!({}, ...args)) as T,
    names: [...handlers.keys()], asked, stores, secrets
  }
}

/** The app asks this module instead of its own stand-ins, so a test goes from the window to the requests and back.
    It ends when the app is closed. */
export async function connectJira(app: ElectronApplication, main: Awaited<ReturnType<typeof jiraMain>>) {
  const server = createServer(async (request, response) => {
    let text = ''
    for await (const part of request) text += part
    const { name, args } = JSON.parse(text)
    const result = await main.call(name, ...args.map((value: unknown) => value ?? undefined))
      .then(value => ({ value }), error => ({ error: error instanceof Error ? error.message : String(error) }))
    response.end(JSON.stringify(result))
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  app.once('close', () => { server.close(); server.closeAllConnections() })
  await app.evaluate(({ ipcMain }, { port, names }) => {
    for (const name of names) {
      ipcMain.removeHandler(name)
      ipcMain.handle(name, async (_event, ...args) => {
        const reply = await (await fetch(`http://127.0.0.1:${port}`, { method: 'POST', body: JSON.stringify({ name, args }) })).json()
        if (reply.error !== undefined) throw Error(reply.error)
        return reply.value
      })
    }
  }, { port: (server.address() as AddressInfo).port, names: main.names })
}
