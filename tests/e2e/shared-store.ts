// The real electron/ipc/supabase.ts and the real supabase-js against an invented team server in memory. The server keeps the
// rules of supabase/migrations 001 to 003: who may read, add and change shared tasks, project hours and profiles.
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import path from 'node:path'

export type Row = Record<string, any>
export type Person = { id: string; email: string; employee_id: number; display_name: string; role: 'employee' | 'manager' }
const person = (n: number, name: string, role: Person['role']): Person => ({
  id: `00000000-0000-4000-8000-0000000000${n}${n}`, email: `${name.split(' ')[0].toLowerCase()}@example.invalid`, employee_id: n, display_name: name, role
})
export const DANA = person(1, 'Dana Example', 'employee'), NOAM = person(2, 'Noam Example', 'employee'), MAYA = person(3, 'Maya Example', 'manager')
const PEOPLE = [DANA, NOAM, MAYA]

/** A task as the table keeps it. */
export const task = (row: Row = {}): Row => ({
  id: '00000000-0000-4000-8000-000000000701', customer: 'Acme Labs', project: 'Website revamp', original_hrs_task_id: 101, original_hrs_task_name: 'Design sync',
  jira_issue_key: 'DEMO-7', name: 'Launch page', planned_seconds: null, capped_seconds: 36000, status: 'in_progress', notes: null, assigned_employee_ids: [],
  created_by: DANA.id, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', archived_at: null, ...row
})
/** The hours that somebody has set for the project of that task. */
export const hours = (row: Row = {}): Row => ({
  scope_key: '["acme labs","website revamp"]', customer: 'Acme Labs', project: 'Website revamp', capped_seconds: 80 * 3600,
  created_by: DANA.id, updated_by: DANA.id, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-01T08:00:00Z', ...row
})
/** What a window sends to share a task. */
export const sent = (value: Row = {}): Row => ({
  id: '00000000-0000-4000-8000-000000000701', customerName: 'Acme Labs', projectName: 'Website revamp', originalHrsTaskId: '101', originalHrsTaskName: 'Design sync',
  jiraIssueKey: 'DEMO-7', name: 'Launch page', plannedHours: null, cappedHours: 10, projectCappedHours: null, status: 'in_progress', notes: '', assignedEmployeeIds: [], ...value
})

const KEYS: Record<string, string[]> = { shared_fictive_tasks: ['id', 'jira_issue_key'], shared_project_hour_budgets: ['scope_key'], work_reports: ['id'], profiles: ['id'] }
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const tokenOf = (who: Person) =>
  [{ alg: 'HS256', typ: 'JWT' }, { sub: who.id, email: who.email, role: 'authenticated', session_id: 's', exp: Math.round(Date.now() / 1000) + 3600 }, 'x'].map(encoded).join('.')

export function teamServer(seed: Row = {}) {
  const tables: Record<string, Row[]> = { shared_fictive_tasks: [], shared_project_hour_budgets: [], work_reports: [], profiles: PEOPLE, ...structuredClone(seed) }
  const server = {
    tables,
    /** Every request that changes something: method, table and body. */
    writes: [] as [string, string, Row][],
    calls: [] as string[],
    /** Asked before every answer. What it gives is the answer. */
    trouble: null as null | ((call: string, init: RequestInit) => Response | Promise<Response> | undefined),
    async fetch(input: unknown, init: RequestInit = {}): Promise<Response> {
      const url = new URL(String((input as Request).url ?? input)), method = init.method ?? 'GET', headers = new Headers(init.headers)
      const call = `${method} ${decodeURIComponent(url.pathname + url.search)}`
      server.calls.push(call)
      const other = server.trouble?.(call, init)
      if (other) return other
      const bearer = headers.get('authorization')?.replace(/^Bearer /, '') ?? ''
      const me = bearer.split('.').length === 3 ? PEOPLE.find(item => item.id === JSON.parse(Buffer.from(bearer.split('.')[1], 'base64url').toString()).sub) : undefined
      if (url.pathname === '/auth/v1/user') return me ? json({ id: me.id, aud: 'authenticated', email: me.email, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }) : json({ message: 'invalid JWT' }, 401)
      const name = url.pathname.replace('/rest/v1/', ''), table = tables[name]
      if (!table) return json({ code: 'PGRST205', message: `Could not find the table 'public.${name}' in the schema cache` }, 404)
      const boss = me?.role === 'manager', mine = (row: Row) => boss || row.created_by === me?.id
      const refused = () => json({ code: '42501', message: `new row violates row-level security policy for table "${name}"` }, 403)
      const chosen = (row: Row) => [...url.searchParams].every(([column, rule]) => {
        if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(column)) return true
        const [, how, value] = /^(eq|gt|is|in|not\.is)\.(.*)$/s.exec(rule) ?? []
        if (how === 'eq') return String(row[column]) === value
        // Only moments are compared so.
        if (how === 'gt') return Date.parse(row[column]) > Date.parse(value)
        if (how === 'is' || how === 'not.is') return (row[column] === (value === 'null' ? null : value)) === (how === 'is')
        if (how === 'in') return value.slice(1, -1).split(',').map(item => item.replace(/^"|"$/g, '')).includes(String(row[column]))
        throw Error('A filter that this server does not know: ' + column + '=' + rule)
      })
      const answer = (rows: Row[]) => {
        if (!headers.get('accept')?.includes('pgrst.object')) return json(rows, 200, { 'content-range': `0-${rows.length}/${rows.length}` })
        return rows.length === 1 ? json(rows[0]) : json({ code: 'PGRST116', message: 'Cannot coerce the result to a single JSON object', details: `The result contains ${rows.length} rows` }, 406)
      }
      if (method === 'GET') return answer(table.filter(row => chosen(row) && (name !== 'profiles' || boss || row.id === me?.id)))
      const body = JSON.parse(String(init.body)) as Row
      server.writes.push([method, name, body])
      if (method === 'POST') {
        // The rule for new rows holds for every row that an upsert brings, also when the row exists already.
        if (body.created_by !== me?.id || (name === 'shared_project_hour_budgets' && body.updated_by !== me?.id)) return refused()
        const on = url.searchParams.get('on_conflict'), there = on && headers.get('prefer')?.includes('merge-duplicates') ? table.find(row => row[on] === body[on]) : undefined
        const twice = KEYS[name].find(key => body[key] != null && table.some(row => row !== there && row[key] === body[key]))
        if (twice) return json({ code: '23505', message: `duplicate key value violates unique constraint "${name}_${twice}_key"` }, 409)
        if (there && !mine(there)) return refused()
        const now = new Date().toISOString()
        const row = there ? Object.assign(there, body, { updated_at: now }) : { id: `00000000-0000-4000-8000-${String(table.length).padStart(12, '0')}`, created_at: now, updated_at: now, ...body }
        if (!there) table.push(row)
        return answer([row])
      }
      const rows = table.filter(row => chosen(row) && (name === 'work_reports' ? boss || row.employee_id === me?.employee_id : mine(row)))
      if (rows.some(row => !boss && 'created_by' in row && ({ ...row, ...body }).created_by !== me?.id)) return refused()
      if (name === 'shared_project_hour_budgets' && !boss && rows.some(row => ({ ...row, ...body }).updated_by !== me?.id)) return refused()
      for (const row of rows) Object.assign(row, body, { updated_at: new Date().toISOString() })
      return answer(rows)
    }
  }
  return server
}
export type TeamServer = ReturnType<typeof teamServer>

let bundled: Promise<string> | null = null
const root = path.resolve('.')
// The Keychain, the settings, HRS and the page after a confirmation e-mail are stand-ins. Nothing leaves this process.
const bundle = () => (bundled ??= build({
  entryPoints: [path.join(root, 'electron/ipc/supabase.ts')], bundle: true, write: false, format: 'cjs', platform: 'node', target: 'node20', logLevel: 'silent',
  external: ['electron', 'electron-store', 'invented-keychain'], supported: { 'dynamic-import': false },
  plugins: [{ name: 'invented', setup: plugin => {
    plugin.onResolve({ filter: /^keytar$/ }, () => ({ path: 'invented-keychain', external: true }))
    plugin.onLoad({ filter: /electron[\\/]ipc[\\/]hrs\.ts$/ }, () => ({ loader: 'ts', contents:
      `export const getHrsSessionLogin = async () => null, getHrsSessionKey = async () => 'invented', assertFirstManagerEligibility = async () => { throw Error('not eligible') }` }))
    plugin.onLoad({ filter: /confirmationServer\.ts$/ }, () => ({ loader: 'ts', contents:
      `export const SUPABASE_CONFIRMATION_REDIRECT_URL = 'http://localhost:3000'; export const ensureSupabaseConfirmationServer = async () => true` }))
  } }]
}).then(made => made.outputFiles[0].text))

/** One computer: the handlers of the main process with this person signed in to the team account. `later` is its setTimeout. */
export async function computer(server: TeamServer, who: Person | null, later: (run: () => void, ms?: number) => unknown = setTimeout) {
  const text = await bundle(), handlers = new Map<string, (event: unknown, ...values: unknown[]) => unknown>()
  const stores: Record<string, Row> = {}
  class Store {
    name: string
    constructor({ name = 'config' } = {}) { this.name = name; stores[name] ??= {} }
    get(key: string, other?: unknown) { return stores[this.name][key] ?? other }
    set(key: string, value: unknown) { stores[this.name][key] = value }
    delete(key: string) { delete stores[this.name][key] }
    has(key: string) { return key in stores[this.name] }
  }
  const secret = who && JSON.stringify({ access_token: tokenOf(who), refresh_token: 'invented', expires_at: Math.round(Date.now() / 1000) + 3600 })
  const outside: Record<string, unknown> = {
    electron: { app: { isPackaged: true, getPath: () => '/nonexistent-invented' }, ipcMain: { handle: (name: string, run: never) => handlers.set(name, run) }, safeStorage: { isEncryptionAvailable: () => false }, shell: {}, BrowserWindow: {} },
    'electron-store': Store, 'invented-keychain': { getPassword: async () => secret, setPassword: async () => {}, deletePassword: async () => true }
  }
  const need = createRequire(path.join(root, 'package.json')), module = { exports: {} as Record<string, () => void> }
  new Function('module', 'exports', 'require', '__dirname', '__filename', 'fetch', 'setTimeout', text)(
    module, module.exports, (name: string) => outside[name] ?? need(name), root, root, server.fetch, later)
  module.exports.registerSupabaseIpc()
  return (name: string, ...values: unknown[]): Promise<any> => {
    const run = handlers.get('supabase:' + name)
    return run ? Promise.resolve(run({}, ...values)) : Promise.reject(Error('There is no supabase:' + name))
  }
}
