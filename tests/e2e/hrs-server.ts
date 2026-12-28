import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'
import { needsDayDetails, resolveDayRows, type DayGuard, type DayRow } from '../../src/dayIntegrity'

// A file of the main process with its real code. Everything around it (Electron, its stores, the network) is handed in,
// so no Electron starts, no Keychain opens and nothing is sent.
export async function mainModule(file: string, around: Record<string, unknown>, fetch: (url: string, init: RequestInit) => Promise<Response>) {
  const made = await build({
    entryPoints: [file], bundle: true, write: false, platform: 'node', format: 'cjs', logLevel: 'silent',
    plugins: [{ name: 'around', setup(run) {
      run.onResolve({ filter: /.*/ }, ({ path: name }) => (name in around ? { path: name, namespace: 'around' } : undefined))
      run.onLoad({ filter: /.*/, namespace: 'around' }, ({ path: name }) => ({ contents: `module.exports = around[${JSON.stringify(name)}]` }))
    } }]
  })
  const module = { exports: {} as any }
  new Function('module', 'exports', 'require', 'around', 'fetch', 'setTimeout', made.outputFiles[0].text)(module, module.exports, createRequire(path.resolve('package.json')), around, fetch,
    (run: () => void, ms = 0) => setTimeout(run, ms / 100)) // What it waits for passes a hundred times faster.
  return module.exports
}

/** place: where the work was done, OFFICE when it is left out. */
export type Held = { taskId: number; from: string; to: string; comment: string; place?: string }
const m = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
/** Until midnight is 00:00. */
const span = (from: string, to: string) => (m(to) || 1440) - m(from)
const length = (from: string, to: string) => String(Math.floor(span(from, to) / 60)).padStart(2, '0') + ':' + String(span(from, to) % 60).padStart(2, '0')
/** What HRS shows instead of an answer, with a status that says nothing is wrong. */
export const page200 = (type = 'text/html; charset=utf-8') => new Response('<html><body>HRS</body></html>', { headers: { 'content-type': type } })
/** A row as the app sends it. */
export const sent = (row: Held, i = 0) => ({
  id: i + 1, from: row.from, to: row.to, hours_HHMM: length(row.from, row.to), hours: Math.round(span(row.from, row.to) / 0.6) / 100,
  comment: row.comment, notSaved: true, reporting_from: row.place ?? 'OFFICE', taskId: row.taskId
})

/** The real electron/ipc/hrs.ts against an HRS in memory that answers as recorded: a day without times, its slots nested in their task. */
export async function hrsServer(days: Record<string, Held[]>) {
  const handlers = new Map<string, (...args: any[]) => any>()
  /** instead: answers the next save without keeping it. closed: the part of HRS that only shows a page, such as its sign-in.
      asked: the questions to HRS. keys: how often a hidden window went for the key of HRS, which takes seconds. */
  const server = { days, posts: [] as Held[][], instead: null as null | (() => Response), closed: '', asked: 0, keys: 0,
    /** Tasks that HRS keeps with their hours only, and how it shows them. flips: every save turns one way into the other. */
    hours: {} as Record<number, 'blank' | 'midnight'>, flips: false,
    /** How often HRS still answers with the day as it was after it took a save. */
    behind: 0 }
  let old: { date: string; rows: Held[]; left: number } | null = null, shown = { date: '', rows: [] as Held[] }
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const fetch = async (address: string, init: RequestInit) => {
    const url = new URL(address), date = url.searchParams.get('date') ?? url.searchParams.get('startDate') ?? ''
    server.asked++
    if (server.closed && url.pathname.startsWith(server.closed)) return page200()
    if (url.pathname === '/api/getReports/' || shown.date !== date) shown = { date, rows: old && old.date === date && old.left-- > 0 ? old.rows : server.days[date] ?? [] }
    const held = shown.rows, slot = (row: Held) => server.hours[row.taskId] === 'blank' ? { from: '00:00', to: '00:00' } : { from: row.from, to: row.to }
    const rows = held.map(row => ({ taskId: row.taskId, hours_HHMM: length(row.from, row.to), comment: row.comment, reporting_from: row.place ?? 'OFFICE' }))
    if (url.pathname === '/api/getReports/') return json({ days: [{ date, minWorkLog: 9, isHoliday: false, reports: rows }] })
    if (url.pathname === '/api/user_work_logs/') return json([...new Set(rows.map(row => row.taskId))].map(taskId => ({
      taskId, reporting_mode: server.hours[taskId] ? 'HOURLY' : 'FROM_TO',
      reports: held.flatMap((row, i) => (row.taskId === taskId ? [{ id: i + 1, ...slot(row), ...rows[i], taskId: undefined }] : []))
    })))
    const body = JSON.parse(String(init.body)), answer = server.instead
    server.posts.push(body.workLogs)
    server.instead = null
    if (answer) return answer()
    old = server.behind ? { date: body.date, rows: server.days[body.date] ?? [], left: server.behind } : null
    if (server.flips) for (const id in server.hours) server.hours[id] = server.hours[id] === 'blank' ? 'midnight' : 'blank'
    server.days[body.date] = body.workLogs.map(({ taskId, from, to, hours_HHMM, comment, reporting_from: place }: Held & { hours_HHMM: string; reporting_from: string }) =>
      ({ taskId, ...(server.hours[taskId] ? { from: '00:00', to: hours_HHMM } : { from, to }), comment, ...(place === 'OFFICE' ? {} : { place }) }))
    return json({ status: 'ok' })
  }
  let opened = ''
  const page = { getURL: () => opened, executeJavaScript: async () => 'fixture-key-0123456789',
    on: (event: string, tell: () => void) => { if (event === 'did-finish-load') setTimeout(tell) } }
  const { registerHrsIpc } = await mainModule('electron/ipc/hrs.ts', {
    electron: {
      app: { isPackaged: true }, ipcMain: { handle: (name: string, f: (...args: any[]) => any) => handlers.set(name, f) },
      session: { fromPartition: () => ({ cookies: { get: async () => [{ name: 'sessionid', value: 'fixture-session-1' }] } }) },
      BrowserWindow: class { webContents = page; async loadURL(address: string) { opened = address; server.keys++ } close() {} }
    },
    'electron-store': class { has() { return false } get() { return undefined } set() {} delete() {} },
    '../hrs/credentials': {}
  }, fetch as never)
  registerHrsIpc(async () => true)
  const call = (name: string, ...args: unknown[]) => handlers.get(name)!(null, ...args)
  /** The day as the app reads it before it changes something. */
  const read = async (date: string): Promise<DayGuard> => {
    const rows = (await call('hrs:getReports', date, date, true)).days[0].reports as DayRow[]
    return { before: resolveDayRows(rows, rows.some(needsDayDetails) ? await call('hrs:getWorkLogs', date, true) : []), session: await call('hrs:getSessionKey') }
  }
  const save = async (date: string, rows: Held[], guard?: DayGuard): Promise<boolean> => {
    const now = guard ?? await read(date)
    return rows.length ? call('hrs:logWork', { date, workLogs: rows.map(sent) }, now) : call('hrs:deleteLog', date, now)
  }
  return { server, read, save, call }
}
