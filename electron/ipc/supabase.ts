import { app, ipcMain } from 'electron'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { RealtimeTransport } from '../supabase/realtimeTransport'
import {
  forgetTeamAnswer,
  getSupabaseConfig,
  getSupabaseSession,
  lastTeamAnswer,
  rememberTeamAnswer,
  setSupabaseConfig,
  setSupabaseSession
} from '../supabase/config'
import {
  ensureSupabaseConfirmationServer,
  SUPABASE_CONFIRMATION_REDIRECT_URL
} from '../supabase/confirmationServer'
import { randomUUID } from 'node:crypto'
import { assertFirstManagerEligibility, getHrsSessionKey, getHrsSessionLogin } from './hrs'
import { completeReportPages } from '../../src/reportPages'
import { reportAccountMatch, visibleAccount, CONFIRM_REPORT_ACCOUNT, TEAM_DATA_AWAY, WRONG_REPORT_ACCOUNT } from '../../src/reportProfile'
import { checkPersonalSnapshotScope, confirmedDays, DIFFERENT_ACCOUNT, validEmployeeId } from '../../src/reportProfile'
import { planPersonalWrites, routeNewFallback } from '../../src/personalReportInventory'
import type { Commitment, CommitmentCatalog, CommitmentChange, CommitmentScope } from '../../src/commitments'
import { mappedEmployee, recentProjects, recentWindow, type RecentProfile, type RecentProject, type RecentReport } from '../../src/recentProjects'

type SupabaseProfile = {
  id: string
  email: string
  employee_id: number | null
  display_name: string | null
  role: 'manager' | 'employee'
}

type WorkReportRow = {
  id: string
  employee_id: number
  employee_name: string
  customer: string
  project: string | null
  task_id: number | null
  task_name: string
  report_date: string
  seconds: number
  comment: string | null
  reporting_from: string | null
  from_time: string | null
  to_time: string | null
  shared_fictive_task_id: string | null
  source: string
  synced_at?: string
  updated_at?: string
}

type WorkReportInput = Omit<WorkReportRow, 'source' | 'synced_at'> & {
  source?: string
  attribution_fallback?: boolean
}

type SharedFictiveTaskUsageRow = {
  task_id: string
  used_seconds: number
  contributor_count: number
  last_reported_at: string | null
  employees?: unknown
}

type SprintTaskUsage = {
  issueKey: string
  taskId: string
  taskName: string
  usedSeconds: number
  budgetSeconds: number | null
  employees: Array<{
    employeeId: number
    employeeName: string
    seconds: number
    completedAt: string | null
  }>
  completionAvailable: boolean
  completionRequiredCount: number
  completionCount: number
}

type SprintTaskCompletionStatusRow = {
  task_id: string
  required_count: number
  completed_count: number
  completions?: unknown
}

type MissionStatus = 'todo' | 'in_progress' | 'blocked' | 'done' | 'archived'

type SharedFictiveTaskRow = {
  id: string
  customer: string
  project: string | null
  original_hrs_task_id: number
  original_hrs_task_name: string | null
  jira_issue_key: string
  name: string
  planned_seconds: number | null
  capped_seconds: number | null
  status: MissionStatus
  notes: string | null
  assigned_employee_ids: number[] | null
  created_by: string
  created_at: string
  updated_at: string
  archived_at: string | null
}

type SharedProjectHourBudgetRow = {
  scope_key: string
  customer: string
  project: string
  capped_seconds: number
  created_by: string
  updated_by: string
  created_at: string
  updated_at: string
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const JIRA_ISSUE_KEY_REGEX = /^[A-Z][A-Z0-9_]{0,14}-[0-9]+$/
const MISSION_STATUSES = new Set<MissionStatus>([
  'todo',
  'in_progress',
  'blocked',
  'done',
  'archived'
])
type OpenedClient = { configKey: string; promise: Promise<SupabaseClient>; ready: boolean }
let cachedSupabaseClient: OpenedClient | null = null
/** The only client that may store a sign-in. One that was signed out here can still be renewing its own. */
let usedClient: SupabaseClient | null = null
/** Until then nobody but the user makes the app ask again for a sign-in that could not be confirmed. */
let restoreAgain = 0
/** A sign-out deletes the stored sign-in. What is still there meanwhile must not be used again. */
let signingOut: Promise<unknown> = Promise.resolve()
const e2eSprintCompletionDates = new Map<string, Map<number, string>>([
  [
    '00000000-0000-4000-8000-000000000601',
    new Map([[1, '2026-09-15T08:30:00.000Z']])
  ]
])

function cleanString(value: unknown, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function cleanNullableString(value: unknown, max = 500) {
  const cleaned = cleanString(value, max)
  return cleaned || null
}

function cleanNumber(value: unknown) {
  const numberValue = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(numberValue) ? numberValue : null
}

function validateDate(value: unknown) {
  const text = cleanString(value, 20)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new Error('Invalid date')
  }
  return text
}

function cleanUuid(value: unknown, required = false) {
  const uuid = cleanString(value, 80)
  if (!uuid && !required) return null
  if (!UUID_REGEX.test(uuid)) throw new Error('Invalid shared task ID')
  return uuid
}

function cleanNullableHours(value: unknown) {
  if (value === undefined || value === null || value === '') return null
  const hours = cleanNumber(value)
  if (hours === null || hours < 0 || hours > 100_000) {
    throw new Error('Invalid shared task hours')
  }
  return hours
}

function normalizeSharedProjectKeyPart(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

function getSharedProjectScopeKey(customer: string, project?: string | null) {
  const normalizedCustomer = customer.trim() || 'No customer'
  const normalizedProject = project?.trim() || normalizedCustomer
  return JSON.stringify([
    normalizeSharedProjectKeyPart(normalizedCustomer),
    normalizeSharedProjectKeyPart(normalizedProject)
  ])
}

/** A cap in hours. Reports are counted in whole minutes, so a cap that was typed as 14.33 holds 14:19 of them. */
const capHours = (seconds: number) => Math.floor(seconds / 60) / 60

function normalizeSharedFictiveTask(
  row: SharedFictiveTaskRow,
  projectBudget: Pick<SharedProjectHourBudgetRow, 'capped_seconds' | 'created_at'> | null = null
) {
  return {
    id: row.id,
    customerName: row.customer,
    projectName: row.project,
    name: row.name,
    jiraIssueKey: row.jira_issue_key,
    hrsTaskIds: [String(row.original_hrs_task_id)],
    originalHrsTaskName: row.original_hrs_task_name,
    virtual: true,
    assignedEmployees: (row.assigned_employee_ids ?? []).map(String),
    plannedHours:
      typeof row.planned_seconds === 'number' ? row.planned_seconds / 3600 : null,
    cappedHours:
      typeof row.capped_seconds === 'number' ? capHours(row.capped_seconds) : null,
    projectCappedHours:
      typeof projectBudget?.capped_seconds === 'number' ? capHours(projectBudget.capped_seconds) : null,
    projectBudgetCreatedAt: projectBudget?.created_at ?? null,
    status: row.status,
    dependencies: [],
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    shared: true,
    createdBy: row.created_by,
    archivedAt: row.archived_at
  }
}

// The database has no such table, column or function. An error that only names the table has another reason.
const NOT_INSTALLED = new Set(['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'])

function isSharedProjectBudgetSchemaMissing(error: { code?: string } | null | undefined) {
  return NOT_INSTALLED.has(error?.code ?? '')
}

function normalizeUsageEmployees(value: unknown) {
  if (!Array.isArray(value)) return []
  return value
    .map(item => {
      const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
      const employeeId = cleanNumber(record.employeeId ?? record.employee_id)
      const employeeName = cleanString(record.employeeName ?? record.employee_name, 250)
      const seconds = cleanNumber(record.seconds)
      if (employeeId === null || !employeeName || seconds === null) return null
      return {
        employeeId,
        employeeName,
        seconds: Math.max(0, seconds)
      }
    })
    .filter(
      (
        employee
      ): employee is { employeeId: number; employeeName: string; seconds: number } =>
        Boolean(employee)
    )
    .sort((a, b) => b.seconds - a.seconds || a.employeeName.localeCompare(b.employeeName))
}

function normalizeSprintCompletions(value: unknown) {
  if (!Array.isArray(value)) {
    return new Map<number, { employeeName: string; completedAt: string | null }>()
  }
  return new Map(
    value
      .map(item => {
        const record = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
        const employeeId = cleanNumber(record.employeeId ?? record.employee_id)
        if (employeeId === null) return null
        const employeeName =
          cleanString(record.employeeName ?? record.employee_name, 250) ||
          `Employee ${employeeId}`
        const completedAt = cleanNullableString(record.completedAt ?? record.completed_at, 100)
        return [employeeId, { employeeName, completedAt }] as const
      })
      .filter(
        (
          item
        ): item is readonly [number, { employeeName: string; completedAt: string | null }] =>
          Boolean(item)
      )
  )
}

function isSprintCompletionSchemaMissing(
  error: { code?: string; message?: string } | null | undefined
) {
  const message = error?.message?.toLowerCase() ?? ''
  return (
    error?.code === '42P01' ||
    error?.code === '42883' ||
    message.includes('sprint_task_completions') ||
    message.includes('get_sprint_task_completion_status') ||
    message.includes('set_sprint_task_completion')
  )
}

function isSharedUsageFunctionMissing(
  error: { code?: string; message?: string } | null | undefined
) {
  const message = error?.message?.toLowerCase() ?? ''
  return (
    error?.code === '42883' ||
    error?.code === 'PGRST202' ||
    (message.includes('get_shared_fictive_task_usage') &&
      (message.includes('could not find') ||
        message.includes('does not exist') ||
        message.includes('schema cache')))
  )
}

function isSharedSchemaMissing(error: { code?: string } | null | undefined) {
  return NOT_INSTALLED.has(error?.code ?? '')
}

function sharedTaskFailure(error: { code?: string; message: string }) {
  return new Error(isSharedSchemaMissing(error)
    ? 'Shared tasks database is not installed. Apply Supabase migration 002_shared_fictive_tasks.sql.'
    : error.message)
}

// The reports on the task carry its name too. They keep the old one when this fails; the task itself is renamed.
async function renameSharedReports(client: SupabaseClient, taskId: string, name: string) {
  const { error } = await client.from('work_reports').update({ task_name: name }).eq('shared_fictive_task_id', taskId)
  if (error) console.warn('[SUPABASE SHARED TASK RENAME]', error.message)
}

// A task of the team, also one that was deleted: by its id, or by its Jira issue, which belongs to one task for ever.
async function findSharedTask(client: SupabaseClient, id: string | null, jiraIssueKey = '') {
  for (const [column, value] of [['id', id], ['jira_issue_key', jiraIssueKey]] as const) {
    if (!value) continue
    const { data, error } = await client.from('shared_fictive_tasks').select('*').eq(column, value).maybeSingle()
    if (error) throw sharedTaskFailure(error)
    if (data) return data as SharedFictiveTaskRow
  }
  return null
}

async function persistSupabaseAuthSession(
  client: SupabaseClient,
  session: { access_token: string; refresh_token: string; expires_at?: number } | null
) {
  if (client !== usedClient) return
  await setSupabaseSession(
    session
      ? {
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at
        }
      : null
  )
}

// No answer, "not now" and a fault of the server pass by themselves. Only a clear no means signed out.
const passes = (status: number | undefined) =>
  !status || status === 408 || status === 425 || status === 429 || status >= 500

let renewAgain = 0
const noAnswer = (status: number) =>
  new Response(JSON.stringify({ message: TEAM_DATA_AWAY }), { status, headers: { 'content-type': 'application/json' } })
/** supabase-js reads nothing else, whatever the answer calls itself. */
function isJson(text: string) {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}
// Every request to the team server goes through here.
async function teamFetch(input: RequestInfo | URL, init?: RequestInit) {
  const address = String(input instanceof Request ? input.url : input)
  const renewal = address.includes('/token?grant_type=refresh_token'), data = address.includes('/rest/v1/')
  if (renewal && Date.now() < renewAgain) return noAnswer(503)
  // One request without an answer would hold up everything behind it.
  const late = new AbortController()
  const timer = setTimeout(() => late.abort(), 30_000)
  let answer: Response, text: string
  try {
    answer = await fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, late.signal]) : late.signal })
    // The whole answer counts, not only its beginning.
    text = await answer.clone().text()
  } catch (error) {
    if (late.signal.aborted) return noAnswer(504)
    if (!data) throw error
    // After a 520 the library reads three times more, as it does without a connection. It never writes twice.
    return noAnswer(520)
  } finally {
    clearTimeout(timer)
  }
  const json = isJson(text)
  if (renewal && !answer.ok && (passes(answer.status) || !json)) {
    // supabase-js forgets the sign-in when it cannot be renewed, also after "too many requests", an error 500 or the page of
    // a hotel's network. Only 502, 503 and 504 mean "later" to it. It asks eight times in half a minute then, and the whole
    // office shares one allowance: after "too many" it gets the same answer from here.
    if (answer.status === 429) renewAgain = Date.now() + 60_000
    return noAnswer(503)
  }
  // The page of a gateway or of a hotel's network is no answer. What the database cannot do now, it can do later.
  if (text && !json) return noAnswer(passes(answer.status) ? answer.status : 504)
  return data && passes(answer.status) ? noAnswer(answer.status) : answer
}

/** Nobody waits longer than this. The work goes on, and the next question finds its result. */
async function inTime<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(TEAM_DATA_AWAY)), milliseconds)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

async function openSupabaseClient(url: string, publishableKey: string) {
  const client = createClient(url, publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: true
    },
    global: {
      fetch: teamFetch
    },
    realtime: {
      transport: RealtimeTransport
    }
  })
  usedClient = client

  const storedSession = await getSupabaseSession()
  if (storedSession?.access_token && storedSession.refresh_token) {
    let { data, error } = await client.auth.setSession({
      access_token: storedSession.access_token,
      refresh_token: storedSession.refresh_token
    })
    if (error || !data.session) {
      const refreshed = await client.auth.refreshSession({
        refresh_token: storedSession.refresh_token
      })
      data = refreshed.data
      error = refreshed.error
    }
    if (error && passes(error.status)) {
      // A client without the sign-in would stay "not connected" until the next start.
      void client.auth.stopAutoRefresh()
      throw new Error(TEAM_DATA_AWAY)
    }
    if (!error && data.session) await persistSupabaseAuthSession(client, data.session)
  }

  client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
      if (session) void persistSupabaseAuthSession(client, session)
    } else if (event === 'SIGNED_OUT') {
      void persistSupabaseAuthSession(client, null)
    }
  })
  return client
}

/** `again`: the user asked for it just now. */
async function createSupabaseClient(again = false) {
  await signingOut
  const { url, publishableKey } = getSupabaseConfig()
  const configKey = `${url}\u0000${publishableKey}`
  if (cachedSupabaseClient?.configKey !== configKey) {
    if (!again && Date.now() < restoreAgain) throw new Error(TEAM_DATA_AWAY)
    const opened: OpenedClient = { configKey, promise: openSupabaseClient(url, publishableKey), ready: false }
    cachedSupabaseClient = opened
    opened.promise.then(
      () => { opened.ready = true },
      error => {
        if (cachedSupabaseClient !== opened) return
        cachedSupabaseClient = null
        if (isAway(error)) restoreAgain = Date.now() + 60_000
      }
    )
  }
  return inTime((cachedSupabaseClient as OpenedClient).promise, 5_000)
}

const isAway = (error: unknown) => error instanceof Error && error.message === TEAM_DATA_AWAY

function isRefreshableSupabaseAuthError(error: { message?: string } | null | undefined) {
  const message = error?.message?.toLowerCase() ?? ''
  return (
    message.includes('jwt') ||
    message.includes('token') ||
    message.includes('auth session') ||
    message.includes('not authenticated')
  )
}

async function refreshSupabaseSession(client: SupabaseClient) {
  const { data, error } = await client.auth.refreshSession()
  if (error && passes(error.status)) throw new Error(TEAM_DATA_AWAY)
  if (error || !data.session) return false
  await persistSupabaseAuthSession(client, data.session)
  return true
}

async function getAuthenticatedSupabaseUser(client: SupabaseClient): Promise<User | null> {
  let result = await client.auth.getUser()
  if (result.error?.name === 'AuthSessionMissingError') return null
  if (result.error && isRefreshableSupabaseAuthError(result.error)) {
    if (await refreshSupabaseSession(client)) result = await client.auth.getUser()
  }
  if (result.error) throw new Error(passes(result.error.status) ? TEAM_DATA_AWAY : result.error.message)
  return result.data.user ?? null
}

async function getProfile(client: SupabaseClient, signedInUser?: User): Promise<SupabaseProfile | null> {
  const user = signedInUser ?? await getAuthenticatedSupabaseUser(client)
  if (!user) return null
  return readProfile(client.schema('public'), user.id)
}

async function reportDbForAccount(client: SupabaseClient, expectedId: string) {
  const { data, error } = await client.auth.getSession()
  if (error || !data.session || data.session.user.id !== expectedId) {
    throw new Error('The Supabase account changed. Check your sign-in and retry sync.')
  }
  // schema() creates a separate PostgREST client. Pin its authorization to
  // this operation; don't switch actors between reading the profile and writing.
  const db = client.schema('public')
  db.headers.set('Authorization', 'Bearer ' + data.session.access_token)
  return db
}

async function readProfile(db: Pick<SupabaseClient, 'from'>, userId: string): Promise<SupabaseProfile | null> {
  const { data, error, status } = await db
    .from('profiles')
    .select('id,email,employee_id,display_name,role')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw new Error(passes(status) ? TEAM_DATA_AWAY : error.message)
  return (data as SupabaseProfile | null) ?? null
}

export async function requireSupabaseManager() {
  if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
    if ((process.env.HRS_SPRINT_E2E_ROLE ?? 'manager') !== 'manager') {
      throw new Error('Only managers can edit the Jira Sprint Board.')
    }
    return
  }
  const client = await createSupabaseClient()
  const profile = await getProfile(client)
  if (profile?.role !== 'manager') {
    throw new Error('Only managers can edit the Jira Sprint Board.')
  }
}

export async function requireSupabaseUser() {
  if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') return
  const client = await createSupabaseClient()
  const user = await getAuthenticatedSupabaseUser(client)
  if (!user) throw new Error('Supabase authentication is required.')
}

export async function requireSprintTaskCompletionConsensus(taskId: string, issueKey: string) {
  const safeTaskId = cleanUuid(taskId, true) as string
  const safeIssueKey = cleanString(issueKey, 64).toUpperCase()
  if (!JIRA_ISSUE_KEY_REGEX.test(safeIssueKey)) throw new Error('Invalid Jira issue key.')
  if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
    const requiredByTask = new Map<string, number[]>([
      ['00000000-0000-4000-8000-000000000601', [1, 2]],
      ['00000000-0000-4000-8000-000000000602', [2]]
    ])
    const required = requiredByTask.get(safeTaskId) ?? []
    const expectedIssueByTask = new Map<string, string>([
      ['00000000-0000-4000-8000-000000000601', 'VDA-601'],
      ['00000000-0000-4000-8000-000000000602', 'VDA-602']
    ])
    if (expectedIssueByTask.get(safeTaskId) !== safeIssueKey) {
      throw new Error('The Supabase task is not linked to this Jira issue.')
    }
    const completions = e2eSprintCompletionDates.get(safeTaskId) ?? new Map<number, string>()
    if (!required.length || !required.every(employeeId => completions.has(employeeId))) {
      throw new Error('Every reporting employee must mark this task done first.')
    }
    return
  }
  const client = await createSupabaseClient()
  const user = await getAuthenticatedSupabaseUser(client)
  if (!user) throw new Error('Supabase authentication is required.')
  const { data: linkedTask, error: linkedTaskError } = await client
    .from('shared_fictive_tasks')
    .select('id')
    .eq('id', safeTaskId)
    .eq('jira_issue_key', safeIssueKey)
    .maybeSingle()
  if (linkedTaskError) throw new Error(linkedTaskError.message)
  if (!linkedTask) throw new Error('The Supabase task is not linked to this Jira issue.')
  const { data, error } = await client.rpc('get_sprint_task_completion_status', {
    task_ids_input: [safeTaskId]
  })
  if (error) {
    if (isSprintCompletionSchemaMissing(error)) {
      throw new Error(
        'Sprint completion confirmations are not installed. Apply Supabase migration 005_sprint_task_completions.sql.'
      )
    }
    throw new Error(error.message)
  }
  const status = ((data ?? []) as SprintTaskCompletionStatusRow[])[0]
  const required = Math.max(0, Number(status?.required_count) || 0)
  const completed = Math.max(0, Number(status?.completed_count) || 0)
  if (!required || completed < required) {
    throw new Error('Every reporting employee must mark this task done first.')
  }
}

function normalizeReportRows(rows: unknown): WorkReportInput[] {
  if (!Array.isArray(rows)) throw new Error('Reports payload must be an array')
  return rows.map((row, index) => {
    if (!row || typeof row !== 'object') throw new Error(`Invalid report row ${index + 1}`)
    const record = row as Record<string, unknown>
    const id = cleanString(record.id, 700)
    const employeeId = cleanNumber(record.employee_id)
    const seconds = cleanNumber(record.seconds)
    if (!id) throw new Error(`Missing report row id ${index + 1}`)
    if (!employeeId) throw new Error(`Missing employee_id for row ${index + 1}`)
    if (seconds === null || seconds < 0) throw new Error(`Invalid seconds for row ${index + 1}`)
    return {
      id,
      employee_id: employeeId,
      employee_name: cleanString(record.employee_name, 250) || `Employee ${employeeId}`,
      customer: cleanString(record.customer, 250) || 'Unknown',
      project: cleanNullableString(record.project, 250),
      task_id: cleanNumber(record.task_id),
      task_name: cleanString(record.task_name, 500) || 'Unknown task',
      report_date: validateDate(record.report_date),
      seconds,
      comment: cleanNullableString(record.comment, 1000),
      reporting_from: cleanNullableString(record.reporting_from, 100),
      from_time: cleanNullableString(record.from_time, 20),
      to_time: cleanNullableString(record.to_time, 20),
      shared_fictive_task_id: cleanUuid(record.shared_fictive_task_id),
      attribution_fallback: typeof record.attribution_fallback === 'boolean' ? record.attribution_fallback : undefined,
      source: cleanString(record.source, 40) || 'hrs'
    }
  })
}

type ExistingReport = WorkReportRow & { synced_by: string | null; updated_at: string }
type ReportTicket = {
  session: string
  actor: string
  employee: number
  from: string
  to: string
  expires: number
  existing: ExistingReport[]
}
const tickets = new Map<string, ReportTicket>()
let confirmedAccount = ''
let accountEpoch = 0
function clearReportAccount() {
  confirmedAccount = ''
  accountEpoch++
  tickets.clear()
}

function rpcFailure(error: {code?:string; message:string}) {
  return new Error(['42883','PGRST202'].includes(error.code ?? '')
    ? 'Supabase migration 006 is required for safe sync and shared capacity. Ask an administrator to install it.'
    : error.message)
}

function assertReportingEnabled() {
  if (!app.isPackaged && (process.env.HRS_E2E === '1' || process.env.HRS_SPRINT_E2E === '1')) {
    throw Error('Supabase synchronization is disabled in E2E tests.')
  }
}

async function personalContext(record: Record<string, unknown>) {
  assertReportingEnabled()
  const epoch = accountEpoch
  const auth = await createSupabaseClient()
  const user = await getAuthenticatedSupabaseUser(auth)
  if (!user) throw Error('Sign in to Supabase in Settings before syncing.')
  const db = await reportDbForAccount(auth, user.id)
  const profile = await readProfile(db, user.id)
  if (!profile || !validEmployeeId(profile.employee_id) || record.expectedProfileId !== user.id ||
      record.employeeId !== profile.employee_id || epoch !== accountEpoch) throw Error(DIFFERENT_ACCOUNT)
  return {db, user, profile, employee: profile.employee_id, epoch}
}

async function checkSession(key: unknown, epoch: number) {
  const actual = await getHrsSessionKey()
  if (!actual || actual !== key || epoch !== accountEpoch) throw Error(DIFFERENT_ACCOUNT)
  return actual
}

// Employee commitments (public.employee_commitments). Reads are scoped to the verified
// signed-in profile; every write is decided by change_employee_commitment in the database.
// Each message below is fixed text: a PostgREST or Postgres message never reaches the renderer.
type CommitmentRow = {
  id: string
  profile_id: string
  customer: string
  project: string | null
  percent: number | string
  start_date: string
  end_date: string | null
}
type CommitmentPerson = Pick<SupabaseProfile, 'id' | 'email' | 'display_name' | 'employee_id'>
type CommitmentDbError = { code?: string; message: string }
type CommitmentPage<T> = { data: T[] | null; count: number | null; error: CommitmentDbError | null }
type CommitmentDb = Awaited<ReturnType<typeof reportDbForAccount>>

const COMMITMENT_COLUMNS = 'id,profile_id,customer,project,percent,start_date,end_date'
const COMMITMENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COMMITMENT_DAY = /^20\d{2}-\d{2}-\d{2}$/
const COMMITMENTS_MANAGER_ONLY = 'Only managers can change allocations.'
const COMMITMENTS_NOT_INSTALLED =
  'Allocations are not set up for this team yet. Ask an administrator.'
const COMMITMENTS_UNAVAILABLE = 'The allocations could not be loaded.'
const COMMITMENT_NOT_SAVED = 'The allocation was not changed. Check your connection, then try again.'
const COMMITMENT_REJECTED = 'This change is not allowed. Check the dates and the percentage.'
const COMMITMENT_GONE = 'This allocation is no longer there. Refresh the list, then try again.'
const COMMITMENT_OVERLAP = 'This person already has an allocation for this project in that period.'
const COMMITMENT_INVALID = 'This allocation cannot be saved. Check every field.'

class CommitmentError extends Error {}

const commitmentsE2e = () =>
  !app.isPackaged && (process.env.HRS_E2E === '1' || process.env.HRS_SPRINT_E2E === '1')

// Only the SQLSTATE / PostgREST code is read. The message is dropped.
function commitmentFailure(error: { code?: string } | null | undefined, write: boolean) {
  const code = error?.code ?? ''
  if (['42P01', '42703', '42883', 'PGRST202', 'PGRST204', 'PGRST205'].includes(code)) {
    return new CommitmentError(COMMITMENTS_NOT_INSTALLED)
  }
  if (!write) return new CommitmentError(COMMITMENTS_UNAVAILABLE)
  if (code === '42501') return new CommitmentError(COMMITMENTS_MANAGER_ONLY)
  if (code === '23P01' || code === '23505') return new CommitmentError(COMMITMENT_OVERLAP)
  if (code === 'P0002' || code === 'PGRST116') return new CommitmentError(COMMITMENT_GONE)
  if (code === 'P0001' || code.startsWith('22') || code.startsWith('23')) {
    return new CommitmentError(COMMITMENT_REJECTED)
  }
  return new CommitmentError(COMMITMENT_NOT_SAVED)
}

// Fixed messages pass through; anything else (network, auth, PostgREST) becomes generic text.
async function guardCommitments<T>(write: boolean, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof CommitmentError) throw error
    if (error instanceof Error && error.message === DIFFERENT_ACCOUNT) throw error
    throw new CommitmentError(write ? COMMITMENT_NOT_SAVED : COMMITMENTS_UNAVAILABLE)
  }
}

// The Israel calendar day, wherever the computer is. History is closed relative to it.
function israelDay() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date())
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value)
  return new Date(Date.UTC(part('year'), part('month') - 1, part('day')))
    .toISOString().slice(0, 10)
}

function commitmentUuid(value: unknown) {
  if (typeof value !== 'string' || !COMMITMENT_UUID.test(value)) throw new CommitmentError(COMMITMENT_INVALID)
  return value
}

function commitmentDate(value: unknown) {
  if (typeof value !== 'string' || !COMMITMENT_DAY.test(value)) throw new CommitmentError(COMMITMENT_INVALID)
  const time = Date.parse(value + 'T00:00:00Z')
  // 2026-02-30 parses as March 2: only a real calendar day survives the round trip.
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    throw new CommitmentError(COMMITMENT_INVALID)
  }
  return value
}

function commitmentText(value: unknown) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > 250 || /[\u0000-\u001f\u007f]/.test(text)) throw new CommitmentError(COMMITMENT_INVALID)
  return text
}

function commitmentPercent(value: unknown) {
  const percent = typeof value === 'number' ? Math.round(value * 100) / 100 : NaN
  if (!(percent > 0 && percent <= 100) || Math.abs(percent - (value as number)) > 1e-9) {
    throw new CommitmentError('Enter a percentage above 0 and up to 100, with at most two decimals.')
  }
  return percent
}

function commitmentScope(value: unknown): CommitmentScope {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  const { profileId, url, session } = record
  if (typeof profileId !== 'string' || !COMMITMENT_UUID.test(profileId) ||
      typeof url !== 'string' || !url || url.length > 300 ||
      typeof session !== 'string' || !session || session.length > 4096) throw Error(DIFFERENT_ACCOUNT)
  return { profileId, url, session }
}

// The renderer is untrusted: the change sent to the database is rebuilt from validated fields.
function commitmentChange(input: unknown): CommitmentChange {
  const record = input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  if (record.kind === 'add') {
    const value = record.value && typeof record.value === 'object' && !Array.isArray(record.value)
      ? (record.value as Record<string, unknown>)
      : {}
    const customer = commitmentText(value.customer)
    const start = commitmentDate(value.start)
    const end = value.end == null ? null : commitmentDate(value.end)
    if (end !== null && end < start) throw new CommitmentError('The end date is before the start date.')
    return {
      kind: 'add',
      value: {
        profileId: commitmentUuid(value.profileId),
        customer,
        // Same rule as the shared project key: a blank project is the customer itself.
        project: typeof value.project === 'string' && !value.project.trim() ? customer : commitmentText(value.project),
        percent: commitmentPercent(value.percent),
        start,
        end
      }
    }
  }
  if (record.kind === 'end') {
    return { kind: 'end', id: commitmentUuid(record.id), end: commitmentDate(record.end) }
  }
  if (record.kind === 'replace') {
    return {
      kind: 'replace',
      id: commitmentUuid(record.id),
      start: commitmentDate(record.start),
      percent: commitmentPercent(record.percent)
    }
  }
  if (record.kind === 'cancel') return { kind: 'cancel', id: commitmentUuid(record.id) }
  throw new CommitmentError(COMMITMENT_INVALID)
}

// A row that cannot be verified voids the whole answer: a silently shorter list would
// change someone's target.
function commitmentFromRow(row: CommitmentRow): Commitment {
  const percent = typeof row?.percent === 'string' ? Number(row.percent) : row?.percent
  const project = row?.project ?? ''
  const day = /^\d{4}-\d{2}-\d{2}$/
  if (!row || typeof row.id !== 'string' || !COMMITMENT_UUID.test(row.id) ||
      typeof row.profile_id !== 'string' || !COMMITMENT_UUID.test(row.profile_id) ||
      typeof row.customer !== 'string' || !row.customer.trim() || typeof project !== 'string' ||
      typeof percent !== 'number' || !(percent > 0 && percent <= 100) ||
      typeof row.start_date !== 'string' || !day.test(row.start_date) ||
      (row.end_date !== null && (typeof row.end_date !== 'string' || !day.test(row.end_date) ||
        row.end_date < row.start_date))) {
    throw new CommitmentError(COMMITMENTS_UNAVAILABLE)
  }
  return {
    id: row.id,
    profileId: row.profile_id,
    customer: row.customer,
    project,
    percent,
    start: row.start_date,
    end: row.end_date
  }
}

// Complete, count-verified pages or nothing. The database error is kept only for its code.
async function commitmentPages<T extends { id: string }>(
  read: (start: number, end: number) => PromiseLike<CommitmentPage<T>>
) {
  const seen: { error: CommitmentDbError | null } = { error: null }
  try {
    return await completeReportPages<T>(async (start, end) => {
      const page = await read(start, end)
      seen.error = page.error
      return page
    })
  } catch {
    throw commitmentFailure(seen.error, false)
  }
}

// Fails closed. The request must name the project URL, the Supabase profile and the HRS
// session that are current in the main process, and the database client is pinned to that
// account. verify() repeats the profile, role and session checks; callers run it again
// before data leaves the process and immediately before a write.
async function commitmentContext(input: unknown, manage: boolean) {
  const scope = commitmentScope(input)
  const epoch = accountEpoch
  if (scope.url !== getSupabaseConfig().url) throw Error(DIFFERENT_ACCOUNT)
  const auth = await createSupabaseClient()
  const user = await getAuthenticatedSupabaseUser(auth)
  if (!user || user.id !== scope.profileId) throw Error(DIFFERENT_ACCOUNT)
  const db = await reportDbForAccount(auth, user.id).catch(() => {
    throw Error(DIFFERENT_ACCOUNT)
  })
  const verify = async () => {
    const profile = await readProfile(db, user.id)
    if (!profile || profile.id !== user.id || epoch !== accountEpoch ||
        scope.url !== getSupabaseConfig().url) throw Error(DIFFERENT_ACCOUNT)
    if (manage && profile.role !== 'manager') throw new CommitmentError(COMMITMENTS_MANAGER_ONLY)
    await checkSession(scope.session, epoch)
  }
  await verify()
  return { db, user, verify }
}

// Precise reasons for refusals the database would report only as a code. The database
// repeats every rule; this is never the authority.
async function checkCommitmentChange(db: CommitmentDb, change: CommitmentChange) {
  const today = israelDay()
  if (change.kind === 'add') {
    const { profileId, customer, project, start, end } = change.value
    const person = await readProfile(db, profileId)
    if (!person || !validEmployeeId(person.employee_id)) {
      throw new CommitmentError('This person has no employee number yet. Ask an administrator to add it.')
    }
    const key = getSharedProjectScopeKey(customer, project)
    const existing = await commitmentPages<CommitmentRow>((offset, last) => db.from('employee_commitments')
      .select(COMMITMENT_COLUMNS, { count: 'exact' }).eq('profile_id', profileId)
      .order('start_date').order('id').range(offset, last))
    const sameProject = existing.map(commitmentFromRow)
      .filter(row => getSharedProjectScopeKey(row.customer, row.project) === key)
    // Same rule as the database: only the first assignment to a project may start in the past.
    if (start < today && sameProject.length > 0) {
      throw new CommitmentError('Only the first allocation for a project can start in the past. Choose a start date from today on.')
    }
    const overlaps = sameProject.some(row =>
      (row.end === null || row.end >= start) && (end === null || row.start <= end))
    if (overlaps) throw new CommitmentError(COMMITMENT_OVERLAP)
    return
  }
  const { data, error } = await db.from('employee_commitments')
    .select(COMMITMENT_COLUMNS).eq('id', change.id).maybeSingle()
  if (error) throw commitmentFailure(error, true)
  if (!data) throw new CommitmentError(COMMITMENT_GONE)
  const row = commitmentFromRow(data as CommitmentRow)
  if (change.kind === 'cancel') {
    if (row.start <= today) {
      throw new CommitmentError('Only an allocation that has not started yet can be cancelled. End it instead.')
    }
    return
  }
  if (row.end !== null && row.end < today) throw new CommitmentError('This allocation has already ended.')
  if (change.kind === 'end') {
    if (change.end < row.start) throw new CommitmentError('The end date cannot be before the allocation starts.')
    // Same rule as the database: the inclusive last day is today or later, and never past the current end.
    if (change.end < today) {
      throw new CommitmentError('Past periods cannot be changed. The earliest end date is today.')
    }
    if (row.end !== null && change.end > row.end) {
      throw new CommitmentError('An allocation cannot be extended. End it on its current last day or earlier, or add a new one after it.')
    }
    return
  }
  if (change.start < today) {
    throw new CommitmentError('Past periods cannot be changed. Choose an effective date from today on.')
  }
  if (change.start < row.start) {
    throw new CommitmentError('The new percentage cannot start before the allocation does.')
  }
  if (row.end !== null && change.start > row.end) {
    throw new CommitmentError('The new percentage starts after this allocation ends.')
  }
  if (change.percent === row.percent) throw new CommitmentError('The percentage is unchanged.')
}

export function registerSupabaseIpc() {
  void ensureSupabaseConfirmationServer()

  ipcMain.handle('supabase:getStatus', async (_event, again?: boolean) => {
    if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
      const role = process.env.HRS_SPRINT_E2E_ROLE === 'employee' ? 'employee' : 'manager'
      return {
        configured: true,
        url: 'https://e2e.supabase.invalid',
        hasPublishableKey: true,
        email: `${role}@example.com`,
        profile: {
          id: `e2e-${role}`,
          email: `${role}@example.com`,
          employee_id: role === 'manager' ? 1 : 2,
          display_name: role === 'manager' ? 'E2E Manager' : 'E2E Employee',
          role
        }
      }
    }
    const config = getSupabaseConfig()
    const status = {
      configured: Boolean(config.url && config.publishableKey),
      url: config.url,
      hasPublishableKey: Boolean(config.publishableKey)
    }
    let login: Promise<string | null> | undefined
    try {
      const client = await createSupabaseClient(again === true)
      login = getHrsSessionLogin(true)
      const { user, profile } = await inTime((async () => {
        const user = await getAuthenticatedSupabaseUser(client)
        return { user, profile: user ? await getProfile(client, user) : null }
      })(), 30_000)
      if (user && profile) {
        const { email, employee_id, display_name } = profile
        rememberTeamAnswer(user.id, { profile: { email, employee_id, display_name } })
      }
      // The same pair that a report sync refuses.
      return { ...status, ...visibleAccount(await login, user?.email ?? null, profile) }
    } catch (error) {
      if (!isAway(error)) throw error
      const last = lastTeamAnswer()
      const account = visibleAccount(await (login ?? getHrsSessionLogin(true)), last.email, last.profile)
      return {
        ...status,
        ...account,
        away: { trying: cachedSupabaseClient?.ready === false, tasks: account.email ? last.tasks : [], past: account.email ? last.past : [] }
      }
    }
  })

  ipcMain.handle('supabase:setConfig', async (_event, url: string, publishableKey: string) => {
    clearReportAccount()
    const config = setSupabaseConfig(url, publishableKey)
    cachedSupabaseClient = null
    restoreAgain = 0
    return config
  })

  ipcMain.handle('supabase:signUp', async (_event, email: string, password: string) => {
    clearReportAccount()
    const client = await createSupabaseClient(true)
    const { data, error } = await client.auth.signUp({
      email: cleanString(email, 250),
      password: String(password || ''),
      options: {
        emailRedirectTo: SUPABASE_CONFIRMATION_REDIRECT_URL
      }
    })
    if (error) throw new Error(error.message)
    // An address that has an account gets no mail, and only the missing identity tells: https://github.com/supabase/auth/blob/master/internal/api/signup.go
    if (!data.session && !data.user?.identities?.length) throw new Error('User already registered')
    if (data.session) {
      await setSupabaseSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at
      })
    }
    return { email: data.user?.email ?? null, needsConfirmation: !data.session }
  })

  ipcMain.handle('supabase:signIn', async (_event, email: string, password: string) => {
    clearReportAccount()
    const client = await createSupabaseClient(true)
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanString(email, 250),
      password: String(password || '')
    })
    if (error) throw new Error(error.message)
    if (!data.session) throw new Error('Supabase did not return a session')
    await setSupabaseSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at
    })
    return {
      email: data.user?.email ?? null,
      profile: await getProfile(client)
    }
  })

  ipcMain.handle('supabase:resendConfirmation', async (_event, email: string) => {
    const client = await createSupabaseClient(true)
    const { error } = await client.auth.resend({
      type: 'signup',
      email: cleanString(email, 250),
      options: {
        emailRedirectTo: SUPABASE_CONFIRMATION_REDIRECT_URL
      }
    })
    if (error) throw new Error(error.message)
    return true
  })

  ipcMain.handle('supabase:signOut', async () => {
    clearReportAccount()
    const opened = cachedSupabaseClient?.promise
    // Signed out here first: that has to hold without a connection too, and nothing under way may store the sign-in again.
    cachedSupabaseClient = null
    usedClient = null
    restoreAgain = 0
    forgetTeamAnswer()
    const deleted = setSupabaseSession(null)
    signingOut = deleted.catch(() => {})
    await deleted
    const leaving = opened?.then(async client => {
      void client.auth.stopAutoRefresh()
      // The default scope, 'global', signs out every other computer of the person as well.
      await client.auth.signOut({ scope: 'local' })
    })
    await (leaving && inTime(leaving, 5_000).catch(() => {}))
    return true
  })

  ipcMain.handle('supabase:claimManager', async (_event, payload: unknown) => {
    const r = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {}
    const auth = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(auth)
    if (!user || r.expectedProfileId !== user.id) throw Error(DIFFERENT_ACCOUNT)
    const db = await reportDbForAccount(auth, user.id)
    const profile = await readProfile(db, user.id)
    if (!profile || !validEmployeeId(profile.employee_id) || r.employeeId !== profile.employee_id) throw Error(DIFFERENT_ACCOUNT)
    // The renderer no longer receives the roster to decide this. Eligibility (direct reports and
    // the matching HRS employee, same HRS session) is verified here and throws before the RPC.
    await assertFirstManagerEligibility(profile.employee_id)
    // Role bootstrap must never assign/overwrite the administrator's numeric mapping.
    const {data,error} = await db.rpc('claim_first_manager', {
      display_name_input: cleanNullableString(r.displayName, 250), employee_id_input: null
    })
    if (error) throw Error(error.message)
    return data as SupabaseProfile
  })

  ipcMain.handle('supabase:getWorkReports', async (_event, startDate: string, endDate: string) => {
    if (!app.isPackaged && process.env.HRS_E2E === '1') return []
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw Error('Sign in to Supabase to load reports.')
    const db = await reportDbForAccount(client, user.id)
    const from = validateDate(startDate)
    const to = validateDate(endDate)
    return completeReportPages<WorkReportRow>((offset,last) => db.from('work_reports')
      .select('*',{count:'exact'}).gte('report_date',from).lte('report_date',to)
      .order('report_date').order('employee_name').order('id').range(offset,last))
  })

  ipcMain.handle('supabase:getProjectUsage', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const customer = cleanString(record.customer, 250)
    const project = cleanString(record.project, 250)
    if (!customer || !project) throw new Error('Customer and project are required')
    const startDate = validateDate(record.startDate)
    const endDate = validateDate(record.endDate)
    if (endDate < startDate) throw new Error('Invalid project usage date range')
    if (!app.isPackaged && process.env.HRS_E2E === '1') {
      return {customer,project,startDate,endDate,usedSeconds:0,contributorCount:0,employees:[]}
    }
    const client = await createSupabaseClient()
    const {data,error} = await client.rpc('get_project_report_usage',{
      scope: getSharedProjectScopeKey(customer,project), start_day:startDate, end_day:endDate
    })
    if (error) throw rpcFailure(error)
    const employees = normalizeUsageEmployees(data?.employees)
    const usedSeconds = employees.reduce((sum,item) => sum + item.seconds,0)
    if (!Array.isArray(data?.employees) || data.employees.length !== employees.length ||
        usedSeconds !== data.usedSeconds) throw Error('Incomplete Supabase usage summary.')
    // Contributor names/ids are manager-only. Everyone else, including an unknown profile or a
    // failed lookup, keeps the authoritative aggregate with an empty breakdown.
    let canSeeContributors = false
    try {
      canSeeContributors = (await getProfile(client))?.role === 'manager'
    } catch {
      canSeeContributors = false
    }
    return { customer,project,startDate:validateDate(data.startDate),endDate,
      usedSeconds,contributorCount:employees.length,employees: canSeeContributors ? employees : [] }
  })

  ipcMain.handle('supabase:reserveReportCapacity', async (_event, record: Record<string,unknown>) => {
    const {db,user,employee} = await personalContext(record)
    const customer = cleanString(record.customer,250)
    const project = cleanString(record.project,250)
    if (!customer || !project || !Number.isSafeInteger(record.seconds)) throw Error('Invalid capacity request.')
    const {data,error} = await db.rpc('reserve_report_capacity',{
      actor:user.id, employee, scope:getSharedProjectScopeKey(customer,project),
      task:cleanUuid(record.sharedTaskId, record.sharedTaskId != null),
      duration:record.seconds, report_day:validateDate(record.reportDate)
    })
    if (error) throw rpcFailure(error)
    return cleanUuid(data,true)
  })

  ipcMain.handle('supabase:releaseReportCapacity', async (_event, reservationId:string) => {
    assertReportingEnabled()
    const client = await createSupabaseClient()
    const {error} = await client.rpc('release_report_capacity',{hold_id:cleanUuid(reservationId,true)})
    if (error) throw rpcFailure(error)
  })

  ipcMain.handle('supabase:getSharedFictiveTasks', async () => {
    if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
      return { available: true, globalHoursAvailable: true, tasks: [] }
    }
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) {
      return { available: false, globalHoursAvailable: false, tasks: [] }
    }
    const { data, error } = await client
      .from('shared_fictive_tasks')
      .select('*')
      .is('archived_at', null)
      .order('customer', { ascending: true })
      .order('name', { ascending: true })
    if (error) {
      if (isSharedSchemaMissing(error)) {
        return { available: false, globalHoursAvailable: false, tasks: [] }
      }
      throw new Error(error.message)
    }

    const [{ data: budgetData, error: budgetError }, { data: past }] = await Promise.all([
      client.from('shared_project_hour_budgets').select('*'),
      // The reports of a deleted task stay, and they are still read with its name.
      client.from('shared_fictive_tasks').select('*').not('archived_at', 'is', null).order('archived_at', { ascending: false })
    ])
    const globalHoursAvailable = !budgetError
    if (budgetError && !isSharedProjectBudgetSchemaMissing(budgetError)) {
      throw new Error(budgetError.message)
    }
    const budgets = (budgetData ?? []) as SharedProjectHourBudgetRow[]
    const budgetsByScope = new Map<string, SharedProjectHourBudgetRow>(
      budgets.map(budget => [budget.scope_key, budget])
    )
    // Only a manager can read who the colleagues are.
    const others = [...new Set(budgets.map(budget => budget.created_by))].filter(id => id !== user.id)
    const { data: people } = others.length
      ? await client.from('profiles').select('id,display_name,email').in('id', others)
      : { data: null }
    const names = new Map((people as Pick<SupabaseProfile, 'id' | 'display_name' | 'email'>[] | null)?.map(person =>
      [person.id, person.display_name || person.email]))
    const tasks = ((data ?? []) as SharedFictiveTaskRow[]).map(task =>
      normalizeSharedFictiveTask(
        task,
        budgetsByScope.get(getSharedProjectScopeKey(task.customer, task.project)) ?? null
      )
    )
    const deleted = (past as SharedFictiveTaskRow[] | null)?.map(task => normalizeSharedFictiveTask(task))
    rememberTeamAnswer(user.id, { tasks, ...(deleted ? { past: deleted } : {}) })
    return {
      available: true,
      globalHoursAvailable,
      projectHours: budgets.map(budget => ({
        customerName: budget.customer,
        projectName: budget.project,
        hours: capHours(budget.capped_seconds),
        mine: budget.created_by === user.id,
        setBy: names.get(budget.created_by) ?? null
      })),
      tasks,
      past: deleted
    }
  })

  ipcMain.handle('supabase:upsertSharedFictiveTask', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw new Error('Supabase is not connected. Connect it in Settings.')
    const profile = await getProfile(client)
    const requestedId = cleanUuid(record.id)
    const originalTaskId = cleanNumber(record.originalHrsTaskId ?? record.hrsTaskId)
    if (!originalTaskId || originalTaskId <= 0) throw new Error('Original HRS task is required')
    const jiraIssueKey = cleanString(record.jiraIssueKey, 120).toUpperCase()
    if (!jiraIssueKey) throw new Error('Jira issue is required for a shared task')
    const customer = cleanString(record.customerName, 250)
    const name = cleanString(record.name, 500)
    if (!customer || !name) throw new Error('Customer and task name are required')
    const statusValue = cleanString(record.status, 40) || 'in_progress'
    if (!MISSION_STATUSES.has(statusValue as MissionStatus)) {
      throw new Error('Invalid shared task status')
    }
    const plannedHours = cleanNullableHours(record.plannedHours)
    const cappedHours = cleanNullableHours(record.cappedHours)
    const projectCappedHours = cleanNullableHours(record.projectCappedHours)
    const project = cleanNullableString(record.projectName, 250) ?? customer
    const projectScopeKey = getSharedProjectScopeKey(customer, project)
    const assignedEmployeeIds = Array.isArray(record.assignedEmployeeIds)
      ? record.assignedEmployeeIds
          .map(cleanNumber)
          .filter((value): value is number => typeof value === 'number' && value > 0)
          .slice(0, 200)
      : []

    const existingRow = await findSharedTask(client, requestedId, jiraIssueKey)

    const { data: existingBudgetData, error: existingBudgetError } = await client
      .from('shared_project_hour_budgets')
      .select('*')
      .eq('scope_key', projectScopeKey)
      .maybeSingle()
    if (existingBudgetError && !isSharedProjectBudgetSchemaMissing(existingBudgetError)) {
      throw new Error(existingBudgetError.message)
    }
    let projectBudget = (existingBudgetData as SharedProjectHourBudgetRow | null) ?? null
    const repeat = record.repeat === true
    // The answer for a task that the team has. The hours of its project are set only now: they never stay behind for tasks that could not be saved.
    const withProjectHours = async (task: SharedFictiveTaskRow) => {
      if (projectCappedHours === null || existingBudgetError || task.archived_at) return normalizeSharedFictiveTask(task, projectBudget)
      const projectCappedSeconds = Math.round(projectCappedHours * 3600)
      // The hours of a colleague stay as they are, and neither a repeat nor hours that nobody typed change any. The answer says which hours hold.
      const mayChange = !repeat && record.projectCapIfNone !== true && (projectBudget?.created_by === user.id || profile?.role === 'manager')
      if (projectBudget ? mayChange && projectBudget.capped_seconds !== projectCappedSeconds : projectCappedSeconds > 0) {
        const budgets = client.from('shared_project_hour_budgets')
        const { data: savedBudget, error: saveBudgetError } = await (projectBudget
          ? budgets.update({ capped_seconds: projectCappedSeconds, updated_by: user.id }).eq('scope_key', projectScopeKey)
          : budgets.insert({
              scope_key: projectScopeKey,
              customer,
              project,
              capped_seconds: projectCappedSeconds,
              created_by: user.id,
              updated_by: user.id
            })
        ).select('*').maybeSingle()
        if (saveBudgetError?.code === '23505') {
          // Somebody else has just set them.
          const { data: other } = await client
            .from('shared_project_hour_budgets').select('*').eq('scope_key', projectScopeKey).maybeSingle()
          projectBudget = (other as SharedProjectHourBudgetRow | null) ?? null
        } else if (saveBudgetError) throw new Error(saveBudgetError.message)
        else if (savedBudget) projectBudget = savedBudget as SharedProjectHourBudgetRow
      }
      return normalizeSharedFictiveTask(task, projectBudget)
    }
    // A copy that a computer kept is sent again. What the team has, or had, is never written a second time. Only hours that were lost on their way come after it.
    if (existingRow && repeat) return withProjectHours(existingRow)
    if (existingBudgetError && projectCappedHours !== null) {
      throw new Error(
        'Global project hours are not installed. Apply Supabase migration 003_global_project_hours.sql.'
      )
    }

    if (
      existingRow &&
      existingRow.created_by !== user.id &&
      profile?.role !== 'manager'
    ) {
      return withProjectHours(existingRow)
    }

    const row = {
      customer,
      project,
      original_hrs_task_id: originalTaskId,
      original_hrs_task_name: cleanNullableString(record.originalHrsTaskName, 500),
      jira_issue_key: jiraIssueKey,
      name,
      planned_seconds: plannedHours === null ? null : Math.round(plannedHours * 3600),
      capped_seconds: cappedHours === null ? null : Math.round(cappedHours * 3600),
      status: statusValue,
      notes: cleanNullableString(record.notes, 4000),
      assigned_employee_ids: assignedEmployeeIds,
      archived_at: null
    }
    // The database checks the rule for new rows on an upsert even when the row exists, and only its creator passes that.
    const tasks = client.from('shared_fictive_tasks')
    const { data, error } = await (existingRow
      ? tasks.update(row).eq('id', existingRow.id)
      : tasks.insert({ ...row, id: requestedId ?? undefined, created_by: user.id })
    ).select('*').maybeSingle()
    if (error?.code === '23505') {
      // Somebody was faster, or the answer to an earlier try was lost.
      const concurrent = await findSharedTask(client, requestedId, jiraIssueKey)
      if (concurrent) return withProjectHours(concurrent)
    }
    if (error) throw sharedTaskFailure(error)
    if (!data) throw new Error('This shared task can no longer be changed.')
    const savedTask = data as SharedFictiveTaskRow
    if (existingRow && existingRow.name !== name) await renameSharedReports(client, savedTask.id, name)
    return withProjectHours(savedTask)
  })

  // Only the name is written: the caps, the status and the project hours that a window knows can be older than the team's.
  ipcMain.handle('supabase:renameSharedFictiveTask', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const id = cleanUuid(record.id, true) as string
    const name = cleanString(record.name, 500)
    if (!name) throw new Error('Enter a name.')
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw new Error('Supabase is not connected. Connect it in Settings.')
    const { data, error } = await client
      .from('shared_fictive_tasks')
      .update({ name })
      .eq('id', id)
      .is('archived_at', null)
      .select('name,updated_at')
      .maybeSingle()
    if (error) throw sharedTaskFailure(error)
    if (!data) {
      const task = await findSharedTask(client, id)
      throw new Error(!task || task.archived_at
        ? 'This shared task was deleted meanwhile.'
        : 'Only the employee who created this shared task or a manager can rename it.')
    }
    await renameSharedReports(client, id, name)
    return { name: data.name as string, updatedAt: data.updated_at as string }
  })

  // The database counts the hours of a task from the day of created_at on, by the calendar of Israel. A report of an earlier
  // day on the task moves that day back, never forward. Who may rename the task may do this too.
  ipcMain.handle('supabase:startSharedFictiveTask', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const id = cleanUuid(record.id, true) as string
    // Noon there is the same day in summer and in winter.
    const first = new Date(validateDate(record.date) + 'T10:00:00Z')
    if (Number.isNaN(first.getTime())) throw new Error('Invalid date')
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw new Error('Supabase is not connected. Connect it in Settings.')
    const { data, error } = await client
      .from('shared_fictive_tasks')
      .update({ created_at: first.toISOString() })
      .eq('id', id)
      .is('archived_at', null)
      .gt('created_at', first.toISOString())
      .select('created_at')
      .maybeSingle()
    if (error) throw sharedTaskFailure(error)
    const task = data ?? await findSharedTask(client, id)
    if (!task || ('archived_at' in task && task.archived_at)) throw new Error('This shared task was deleted meanwhile.')
    if (new Date(task.created_at as string) > first) throw new Error('Only the employee who created this shared task or a manager can count earlier days in it.')
    return { createdAt: task.created_at as string }
  })

  // Another cap for a shared task, or for a whole project that has one. Only the cap is written, and the database decides who may.
  ipcMain.handle('supabase:setSharedCap', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
    const id = cleanUuid(record.taskId)
    const customer = cleanString(record.customer, 250)
    if (!id && !customer) throw new Error('Customer and project are required')
    const seconds = Math.round((cleanNullableHours(record.hours) ?? 0) * 3600)
    if (!seconds) throw new Error('Enter the hours of the cap.')
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw new Error('Supabase is not connected. Connect it in Settings.')
    const { data, error } = await (id
      ? client.from('shared_fictive_tasks').update({ capped_seconds: seconds }).eq('id', id).is('archived_at', null)
      : client.from('shared_project_hour_budgets').update({ capped_seconds: seconds, updated_by: user.id })
          .eq('scope_key', getSharedProjectScopeKey(customer, cleanNullableString(record.project, 250) ?? customer))
    ).select('capped_seconds').maybeSingle()
    if (error) throw id ? sharedTaskFailure(error) : new Error(error.message)
    if (!data) {
      const task = id && await findSharedTask(client, id)
      throw new Error(id && (!task || task.archived_at)
        ? 'This shared task was deleted meanwhile.'
        : `Only the employee who ${id ? 'created this shared task' : 'set this cap'} or a manager can change it.`)
    }
    return true
  })

  ipcMain.handle('supabase:archiveSharedFictiveTask', async (_event, taskId: unknown) => {
    const id = cleanUuid(taskId, true) as string
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) throw new Error('Supabase is not connected. Connect it in Settings.')
    const { data, error } = await client
      .from('shared_fictive_tasks')
      .update({ archived_at: new Date().toISOString(), status: 'archived' })
      .eq('id', id)
      .is('archived_at', null)
      .select('id')
      .maybeSingle()
    if (error) throw sharedTaskFailure(error)
    if (!data) {
      const task = await findSharedTask(client, id)
      // Somebody else, or a second press, was faster.
      if (task && !task.archived_at) throw new Error('Only the employee who created this shared task or a manager can delete it.')
    }
    return true
  })

  ipcMain.handle('supabase:getSharedFictiveTaskUsage', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : { taskIds: payload }
    const rawTaskIds = record.taskIds
    const ids = Array.isArray(rawTaskIds)
      ? rawTaskIds.slice(0, 500).map(value => cleanUuid(value, true) as string)
      : []
    const startDate = validateDate(record.startDate)
    const endDate = validateDate(record.endDate)
    if (endDate < startDate) throw new Error('Invalid shared task usage date range')
    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) return []
    if (!ids.length) return []

    const { data, error } = await client.rpc('get_shared_fictive_task_usage', {
      task_ids: ids,
      start_date_input: startDate,
      end_date_input: endDate
    })
    if (error) {
      if (isSharedUsageFunctionMissing(error)) {
        throw new Error(
          'Shared task date-aware usage is not installed. Apply Supabase migration 004_usage_date_boundaries.sql.'
        )
      }
      if (isSharedSchemaMissing(error)) return []
      throw new Error(error.message)
    }
    // Contributor names/ids are manager-only, as in getProjectUsage: one profile lookup after
    // the RPC; an unknown profile or failed lookup hides names but keeps the valid aggregate.
    let canSeeContributors = false
    try {
      canSeeContributors = (await getProfile(client))?.role === 'manager'
    } catch {
      canSeeContributors = false
    }
    // A null/invalid/negative used_seconds is unavailable: drop the row, never report zero.
    return ((data ?? []) as SharedFictiveTaskUsageRow[]).flatMap(row => {
      const raw: unknown = row.used_seconds
      const usedSeconds =
        typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : raw
      if (typeof usedSeconds !== 'number' || !Number.isFinite(usedSeconds) || usedSeconds < 0) return []
      return [{
        taskId: row.task_id,
        usedSeconds,
        contributorCount: Math.max(0, Number(row.contributor_count) || 0),
        lastReportedAt: row.last_reported_at ?? null,
        employees: canSeeContributors ? normalizeUsageEmployees(row.employees) : []
      }]
    })
  })

  ipcMain.handle('supabase:getSprintTaskUsage', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {}
    const issueKeys = Array.from(
      new Set(
        (Array.isArray(record.issueKeys) ? record.issueKeys : [])
          .slice(0, 300)
          .map(value => cleanString(value, 64).toUpperCase())
          .filter(value => JIRA_ISSUE_KEY_REGEX.test(value))
      )
    )
    const startDate = validateDate(record.startDate)
    const endDate = validateDate(record.endDate)
    if (endDate < startDate) throw new Error('Invalid sprint usage date range')
    if (!issueKeys.length) return []

    if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
      const fixtures: Record<string, SprintTaskUsage> = {
        'VDA-600': {
          issueKey: 'VDA-600',
          taskId: '00000000-0000-4000-8000-000000000600',
          taskName: 'Backlog discovery',
          usedSeconds: 0,
          budgetSeconds: 8 * 3600,
          employees: [],
          completionAvailable: true,
          completionRequiredCount: 0,
          completionCount: 0
        },
        'VDA-601': {
          issueKey: 'VDA-601',
          taskId: '00000000-0000-4000-8000-000000000601',
          taskName: 'Active sprint task',
          usedSeconds: 2 * 3600,
          budgetSeconds: 8 * 3600,
          employees: [
            { employeeId: 1, employeeName: 'Eden Levi', seconds: 90 * 60, completedAt: null },
            { employeeId: 2, employeeName: 'Omer Katz', seconds: 30 * 60, completedAt: null }
          ],
          completionAvailable: true,
          completionRequiredCount: 2,
          completionCount: 0
        },
        'VDA-590': {
          issueKey: 'VDA-590',
          taskId: '00000000-0000-4000-8000-000000000590',
          taskName: 'Previous sprint delivery',
          usedSeconds: 6 * 3600,
          budgetSeconds: 8 * 3600,
          employees: [
            { employeeId: 1, employeeName: 'Eden Levi', seconds: 6 * 3600, completedAt: null }
          ],
          completionAvailable: true,
          completionRequiredCount: 1,
          completionCount: 0
        },
        'LSM-30': {
          issueKey: 'LSM-30',
          taskId: '00000000-0000-4000-8000-000000000030',
          taskName: 'LSM backlog item',
          usedSeconds: 0,
          budgetSeconds: 4 * 3600,
          employees: [],
          completionAvailable: true,
          completionRequiredCount: 0,
          completionCount: 0
        },
        'VDA-602': {
          issueKey: 'VDA-602',
          taskId: '00000000-0000-4000-8000-000000000602',
          taskName: 'Employee-startable task',
          usedSeconds: 45 * 60,
          budgetSeconds: 4 * 3600,
          employees: [
            { employeeId: 2, employeeName: 'Omer Katz', seconds: 45 * 60, completedAt: null }
          ],
          completionAvailable: true,
          completionRequiredCount: 1,
          completionCount: 0
        }
      }
      return issueKeys
        .map(issueKey => fixtures[issueKey])
        .filter(Boolean)
        .map(usage => {
          const dates = e2eSprintCompletionDates.get(usage.taskId) ?? new Map<number, string>()
          const employees = usage.employees.map(employee => ({
            ...employee,
            completedAt: dates.get(employee.employeeId) ?? null
          }))
          return {
            ...usage,
            employees,
            completionCount: employees.filter(employee => employee.completedAt).length
          }
        })
    }

    const client = await createSupabaseClient()
    const user = await getAuthenticatedSupabaseUser(client)
    if (!user) return []
    const { data: taskData, error: taskError } = await client
      .from('shared_fictive_tasks')
      .select('id,jira_issue_key,name,planned_seconds,capped_seconds')
      .in('jira_issue_key', issueKeys)
    if (taskError) {
      if (isSharedSchemaMissing(taskError)) return []
      throw new Error(taskError.message)
    }
    const tasks = (taskData ?? []) as Array<
      Pick<
        SharedFictiveTaskRow,
        'id' | 'jira_issue_key' | 'name' | 'planned_seconds' | 'capped_seconds'
      >
    >
    if (!tasks.length) return []
    const { data: usageData, error: usageError } = await client.rpc(
      'get_shared_fictive_task_usage',
      {
        task_ids: tasks.map(task => task.id),
        start_date_input: startDate,
        end_date_input: endDate
      }
    )
    if (usageError) {
      if (isSharedUsageFunctionMissing(usageError)) {
        throw new Error(
          'Shared task date-aware usage is not installed. Apply Supabase migration 004_usage_date_boundaries.sql.'
        )
      }
      throw new Error(usageError.message)
    }
    const usageByTaskId = new Map(
      ((usageData ?? []) as SharedFictiveTaskUsageRow[]).map(row => [row.task_id, row])
    )
    const { data: completionData, error: completionError } = await client.rpc(
      'get_sprint_task_completion_status',
      { task_ids_input: tasks.map(task => task.id) }
    )
    const completionAvailable = !completionError
    if (completionError && !isSprintCompletionSchemaMissing(completionError)) {
      throw new Error(completionError.message)
    }
    const completionByTaskId = new Map(
      ((completionData ?? []) as SprintTaskCompletionStatusRow[]).map(row => [row.task_id, row])
    )
    return tasks.map(task => {
      const usage = usageByTaskId.get(task.id)
      const completion = completionByTaskId.get(task.id)
      const completionDates = normalizeSprintCompletions(completion?.completions)
      const usageEmployees = normalizeUsageEmployees(usage?.employees).map(employee => ({
        ...employee,
        completedAt: completionDates.get(employee.employeeId)?.completedAt ?? null
      }))
      const usageEmployeeIds = new Set(usageEmployees.map(employee => employee.employeeId))
      const employees = [
        ...usageEmployees,
        ...Array.from(completionDates.entries())
          .filter(([employeeId]) => !usageEmployeeIds.has(employeeId))
          .map(([employeeId, completionEntry]) => ({
            employeeId,
            employeeName: completionEntry.employeeName,
            seconds: 0,
            completedAt: completionEntry.completedAt
          }))
      ].sort((left, right) => right.seconds - left.seconds || left.employeeName.localeCompare(right.employeeName))
      return {
        issueKey: task.jira_issue_key,
        taskId: task.id,
        taskName: task.name,
        usedSeconds: Math.max(0, Number(usage?.used_seconds) || 0),
        budgetSeconds: task.capped_seconds || task.planned_seconds || null,
        employees,
        completionAvailable,
        completionRequiredCount: Math.max(0, Number(completion?.required_count) || 0),
        completionCount: Math.max(0, Number(completion?.completed_count) || 0)
      } satisfies SprintTaskUsage
    })
  })

  ipcMain.handle('supabase:setSprintTaskCompletion', async (_event, payload: unknown) => {
    const record = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {}
    const taskId = cleanUuid(record.taskId, true) as string
    const completed = record.completed !== false
    if (!app.isPackaged && process.env.HRS_SPRINT_E2E === '1') {
      const role = process.env.HRS_SPRINT_E2E_ROLE === 'employee' ? 'employee' : 'manager'
      const employeeId = role === 'employee' ? 2 : 1
      const byEmployee = e2eSprintCompletionDates.get(taskId) ?? new Map<number, string>()
      if (completed) byEmployee.set(employeeId, new Date().toISOString())
      else byEmployee.delete(employeeId)
      e2eSprintCompletionDates.set(taskId, byEmployee)
      return { completedAt: byEmployee.get(employeeId) ?? null }
    }
    const client = await createSupabaseClient()
    const { data, error } = await client.rpc('set_sprint_task_completion', {
      task_id_input: taskId,
      completed_input: completed
    })
    if (error) {
      if (isSprintCompletionSchemaMissing(error)) {
        throw new Error(
          'Sprint completion confirmations are not installed. Apply Supabase migration 005_sprint_task_completions.sql.'
        )
      }
      throw new Error(error.message)
    }
    return { completedAt: typeof data === 'string' ? data : null }
  })

  ipcMain.handle('supabase:prepareReportSync', async (_event, record:Record<string,unknown>) => {
    const {db,user,employee,epoch} = await personalContext(record)
    const from = validateDate(record.startDate)
    const to = validateDate(record.endDate)
    const span = Date.parse(to) - Date.parse(from)
    if (!Number.isFinite(span) || span < 0 || span > 30 * 86400000) throw Error('Invalid report interval.')
    const session = await checkSession(record.hrsSessionKey,epoch)
    const pairing = JSON.stringify([session,user.id,employee,user.email])
    const login = await getHrsSessionLogin()
    await checkSession(session,epoch)
    const match = reportAccountMatch(login,user.email ?? '')
    if (match === 'mismatch') {
      clearReportAccount()
      throw Error(WRONG_REPORT_ACCOUNT)
    }
    if (match === 'unknown' && confirmedAccount !== pairing && record.confirmAccount !== true) {
      confirmedAccount = ''
      throw Error(CONFIRM_REPORT_ACCOUNT)
    }
    // Fail before any linked deletion if the atomic migration is not installed.
    const {error} = await db.rpc('lock_personal_profile',{actor:user.id,employee})
    if (error) throw rpcFailure(error)
    await checkSession(session,epoch)
    confirmedAccount = pairing
    const existing = await completeReportPages<ExistingReport>((offset,last) => db.from('work_reports')
      .select('*',{count:'exact'}).eq('employee_id',employee).in('source',['hrs','hrs_manual'])
      .gte('report_date',from).lte('report_date',to).order('id').range(offset,last))
    await checkSession(session,epoch)
    for (const [key,ticket] of tickets) if (ticket.expires < Date.now()) tickets.delete(key)
    if (tickets.size >= 12) tickets.delete(tickets.keys().next().value!)
    const key = randomUUID()
    tickets.set(key,{session, actor:user.id, employee, from, to, existing, expires:Date.now()+300000})
    setTimeout(() => tickets.delete(key),300000).unref()
    return key
  })

  ipcMain.handle('supabase:syncWorkReports', async (_event, record:Record<string,unknown>) => {
    const key = cleanString(record.snapshotTicket,80)
    const ticket = tickets.get(key)
    tickets.delete(key)
    const {db,user,profile,employee,epoch} = await personalContext(record)
    const from = validateDate(record.startDate)
    const to = validateDate(record.endDate)
    if (!ticket || ticket.expires < Date.now() || ticket.actor !== user.id || employee !== ticket.employee ||
        ticket.from !== from || ticket.to !== to) throw Error(DIFFERENT_ACCOUNT)
    const rows = normalizeReportRows(record.rows)
    checkPersonalSnapshotScope(profile,user.id,record.expectedProfileId,employee,from,to,rows)
    const covered = confirmedDays(record.coveredDates,from,to,rows)
    const existing = ticket.existing.filter(old => covered.has(old.report_date))
    const saved = new Map(existing.map(old => [old.id,old]))
    for (const row of rows) {
      const old = saved.get(row.id)
      if (!row.shared_fictive_task_id && old?.shared_fictive_task_id) {
        row.shared_fictive_task_id = old.shared_fictive_task_id
        row.task_name = old.task_name
      }
    }
    const oldScopes = new Set(existing.map(r => r.report_date + ':' + r.task_id))
    const unresolved = rows.filter(row => row.attribution_fallback && row.task_id &&
      !oldScopes.has(row.report_date + ':' + row.task_id))
    const taskIds = [...new Set(unresolved.map(row => row.task_id!))]
    for (let i=0; i<taskIds.length; i+=100) {
      const group = taskIds.slice(i,i+100)
      const catalog = await completeReportPages<Pick<SharedFictiveTaskRow,
        'id'|'original_hrs_task_id'|'customer'|'project'|'created_at'|'updated_at'|'archived_at'>>(
        (offset,last) => db.from('shared_fictive_tasks')
          .select('id,original_hrs_task_id,customer,project,created_at,updated_at,archived_at',{count:'exact'})
          .in('original_hrs_task_id',group).order('id').range(offset,last))
      for (const row of unresolved) {
        if (group.includes(row.task_id!)) Object.assign(row,routeNewFallback(row,catalog))
      }
    }
    const plan = planPersonalWrites(rows,existing,user.id,covered)
    if (plan.review) throw Error('Ownership review required: '+plan.review+' reports need verification. No changes were applied.')
    const writes = [
      ...plan.adopt.map(({previous,row}) => ({
        previousId:previous.id,
        row: !row.shared_fictive_task_id && previous.shared_fictive_task_id
          ? {...row,shared_fictive_task_id:previous.shared_fictive_task_id,task_name:previous.task_name}
          : row
      })),
      ...plan.creates.map(row => ({row})),
      ...plan.updates.map(row => ({previousId:row.id,row}))
    ]
    const versions = existing.map(({id,updated_at,source,synced_by}) => ({id,updated_at,source,synced_by}))
    await checkSession(ticket.session,epoch)
    const {data,error} = await db.rpc('reconcile_personal_reports',{
      actor:user.id, employee, days:[...covered], versions, writes, remove_ids:plan.stale, report_count:rows.length
    })
    if (error) throw rpcFailure(error)
    if (data?.error) throw Error(data.error)
    if (!data?.syncRunId) throw Error('Unknown sync result. Refresh reports; do not log the hours again.')
    return {synced:rows.length,syncRunId:data.syncRunId}
  })

  ipcMain.handle('supabase:getCommitments', (_event, scopeInput: unknown, manage: unknown) =>
    guardCommitments(false, async (): Promise<CommitmentCatalog> => {
      if (typeof manage !== 'boolean') throw new CommitmentError(COMMITMENT_INVALID)
      if (commitmentsE2e()) {
        // Automated runs get an empty catalog and never reach a real project.
        const manager = process.env.HRS_SPRINT_E2E === '1' &&
          (process.env.HRS_SPRINT_E2E_ROLE ?? 'manager') === 'manager'
        if (manage && !manager) throw new CommitmentError(COMMITMENTS_MANAGER_ONLY)
        return { rows: [], people: [] }
      }
      const { db, user, verify } = await commitmentContext(scopeInput, manage)
      if (!manage) {
        const rows = (await commitmentPages<CommitmentRow>((offset, last) => db.from('employee_commitments')
          .select(COMMITMENT_COLUMNS, { count: 'exact' }).eq('profile_id', user.id)
          .order('start_date').order('id').range(offset, last))).map(commitmentFromRow)
        // Row-level security already limits this. A foreign row means the scope cannot be trusted.
        if (rows.some(row => row.profileId !== user.id)) throw new CommitmentError(COMMITMENTS_UNAVAILABLE)
        await verify()
        return { rows, people: [] }
      }
      // Only profiles an administrator mapped to an HRS employee can hold a commitment.
      const mapped = await commitmentPages<CommitmentPerson>((offset, last) => db.from('profiles')
        .select('id,email,display_name,employee_id', { count: 'exact' })
        .not('employee_id', 'is', null).order('id').range(offset, last))
      const people = mapped
        .filter(person => COMMITMENT_UUID.test(person.id) && validEmployeeId(person.employee_id))
        .map(person => ({
          id: person.id,
          employeeId: String(person.employee_id),
          name: cleanString(person.display_name, 250) || cleanString(person.email, 250) ||
            `Employee ${person.employee_id}`
        }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      const known = new Set(people.map(person => person.id))
      const rows = (await commitmentPages<CommitmentRow>((offset, last) => db.from('employee_commitments')
        .select(COMMITMENT_COLUMNS, { count: 'exact' })
        .order('profile_id').order('start_date').order('id').range(offset, last)))
        .map(commitmentFromRow).filter(row => known.has(row.profileId))
      await verify()
      return { rows, people }
    }))

  ipcMain.handle('supabase:getCommitmentProjects', (_event, scopeInput: unknown, profileInput: unknown) =>
    guardCommitments(false, async (): Promise<RecentProject[]> => {
      const profileId = commitmentUuid(profileInput).toLowerCase()
      if (commitmentsE2e()) {
        const manager = process.env.HRS_SPRINT_E2E === '1' &&
          (process.env.HRS_SPRINT_E2E_ROLE ?? 'manager') === 'manager'
        if (!manager) throw new CommitmentError(COMMITMENTS_MANAGER_ONLY)
        return []
      }
      const { db, verify } = await commitmentContext(scopeInput, true)
      const employeeOf = async () => mappedEmployee(profileId, await commitmentPages<RecentProfile>((offset, last) =>
        db.from('profiles').select('id,employee_id', { count: 'exact' })
          .not('employee_id', 'is', null).order('id').range(offset, last)))
      const today = israelDay()
      const period = recentWindow(today)
      const employee = await employeeOf()
      if (employee === null || !period) {
        throw new CommitmentError('This person has no employee number of their own yet. Ask an administrator to add it.')
      }
      const reports = await commitmentPages<RecentReport>((offset, last) => db.from('work_reports')
        .select('id,employee_id,customer,project,report_date,seconds,source,synced_by', { count: 'exact' })
        .eq('employee_id', employee).in('source', ['hrs', 'hrs_manual']).gt('seconds', 0)
        .gte('report_date', period.from).lt('report_date', period.before)
        .order('report_date', { ascending: false }).order('id').range(offset, last))
      if (reports.some(row => row.employee_id !== employee) || (await employeeOf()) !== employee) {
        throw new CommitmentError(COMMITMENTS_UNAVAILABLE)
      }
      await verify()
      return recentProjects(reports, employee, profileId, today)
    }))

  ipcMain.handle('supabase:changeCommitment', (_event, scopeInput: unknown, changeInput: unknown) =>
    guardCommitments(true, async (): Promise<void> => {
      // No fixture path for writes: automated runs can never change a commitment.
      if (commitmentsE2e()) throw new CommitmentError('Commitments cannot be changed in E2E tests.')
      const change = commitmentChange(changeInput)
      const { db, verify } = await commitmentContext(scopeInput, true)
      await checkCommitmentChange(db, change)
      await verify()
      const { data, error } = await db.rpc('change_employee_commitment', { change })
      if (error) throw commitmentFailure(error, true)
      if (data && typeof data === 'object' && (data as { error?: unknown }).error) {
        throw new CommitmentError(COMMITMENT_REJECTED)
      }
    }))
}
