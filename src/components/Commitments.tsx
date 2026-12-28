import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { dayWords, rangeWords } from '../allocationDates'
import { clock } from '../clock'
import type { Commitment, CommitmentCatalog, CommitmentChange, CommitmentInput, CommitmentScope, Goal } from '../commitments'
import { plainMessage } from '../plainWords'
import { getSharedProjectKey } from '../sharedProjects'
import { keepFocus } from './focus'
import { DoneMark, glide } from './motion'
import { Name, Names } from './Names'
import { When } from './When'
import './Commitments.css'

type CommitmentApi = {
  getCommitments: (scope: CommitmentScope, manage: boolean) => Promise<CommitmentCatalog>
  changeCommitment: (scope: CommitmentScope, change: CommitmentChange) => Promise<void>
}
type Person = { id: string; name: string; /** The HRS employee number, or '' when the server did not send one. */ employeeId: string }
type PersonView = Person & { rows: Commitment[]; total: number }
type Catalog = { key: string; rows: Commitment[]; people: Person[]; skipped: number }
type Phase = 'active' | 'upcoming' | 'ended'
type Editor = { id: string; kind: 'end' | 'replace' | 'cancel'; date: string; percent: string }
type Draft = { choice: string; client: string; customer: string; project: string; percent: string; start: string; end: string }
type Issue = { at: string; message: string }
/** What is typed and shown for the one open account; `account` keeps it from ever reaching another one. */
type Entry = { account: string; editor: Editor | null; draft: Draft; issue: Issue | null; history: boolean; adding: boolean; notice: string }
type ProjectOption = { key: string; customer: string; project: string }
type ClientOption = { key: string; customer: string; projects: ProjectOption[] }
type RecentState = 'loading' | 'failed' | 'ready'
type Recent = { at: string; state: RecentState; options: ProjectOption[] }
type OwnState = { key: string; revision: number; rows: Commitment[]; error: string; loading: boolean }
type RunChange = (at: string, change: CommitmentChange, done: string) => void

const LOAD_TIMEOUT_MS = 15_000
const CHANGE_TIMEOUT_MS = 25_000
const REFRESH_MS = 5 * 60_000
const REFRESH_GAP_MS = 30_000
const NOTICE_MS = 5_000
const OPEN_END = '9999-12-31'
const MANUAL = 'manual'
const ADD = 'add'
const TIMEOUT = 'CommitmentTimeout'
const BAD_REPLY = 'The allocations could not be read.'
const UNVERIFIED = 'Manager access could not be verified. Sign in to HRS again, then reopen this screen.'
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const NO_ROWS: Commitment[] = []
const NO_OPTIONS: ProjectOption[] = []
const NO_RECENT: Recent = { at: '', state: 'loading', options: NO_OPTIONS }
const IDLE: OwnState = { key: '', revision: 0, rows: NO_ROWS, error: '', loading: false }

const clean = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
const isOver = (total: number) => total > 100.0001
const emptyDraft = (start: string): Draft => ({ choice: '', client: '', customer: '', project: '', percent: '', start, end: '' })
const blankEntry = (account: string): Entry => ({ account, editor: null, draft: emptyDraft(israelToday()), issue: null, history: false, adding: false, notice: '' })
const byStart = (a: Commitment, b: Commitment) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)
const byEndDesc = (a: Commitment, b: Commitment) => ((a.end ?? OPEN_END) < (b.end ?? OPEN_END) ? 1 : (a.end ?? OPEN_END) > (b.end ?? OPEN_END) ? -1 : 0)
const activeOn = (row: Commitment, day: string) => row.start <= day && (row.end === null || row.end >= day)
const phaseOf = (row: Commitment, today: string): Phase => (row.start > today ? 'upcoming' : row.end !== null && row.end < today ? 'ended' : 'active')
const overlaps = (start: string, end: string | null, other: Commitment) => start <= (other.end ?? OPEN_END) && other.start <= (end ?? OPEN_END)
const totalOn = (rows: Commitment[], day: string, skipId = '') =>
  rows.reduce((sum, row) => (row.id !== skipId && activeOn(row, day) ? sum + row.percent : sum), 0)
const namesOf = (customer: string, project: string) => (project && fold(project) !== fold(customer) ? [customer, project] : [customer])
// Two decimals, like the database column: 12.5% is 0.125 FTE and 0.25% is 0.0025 FTE.
const formatPercent = (value: number) => `${Math.round(value * 100) / 100}%`
const formatFte = (percent: number) => `${Math.round(percent * 100) / 10000} FTE`

function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

function shiftDay(day: string, delta: number) {
  return new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)) + delta)).toISOString().slice(0, 10)
}

// "Today" is always the Israel calendar day, whatever the machine's own time zone is.
const israelClock = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' })
function israelToday() {
  const parts: Record<string, string> = {}
  for (const part of israelClock.formatToParts(new Date())) parts[part.type] = part.value
  return `${parts.year}-${parts.month}-${parts.day}`
}

function useIsraelToday() {
  const [today, setToday] = useState(israelToday)
  useEffect(() => {
    const sync = () => setToday(israelToday())
    const timer = window.setInterval(sync, 60_000)
    window.addEventListener('focus', sync)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', sync)
    }
  }, [])
  return today
}

// Resolved at call time and narrowly typed: a build whose preload lacks the commitment channels fails closed with a clear message.
function commitmentApi(): CommitmentApi {
  const api = (window as unknown as { hrs?: Partial<CommitmentApi> }).hrs
  if (!api || typeof api.getCommitments !== 'function' || typeof api.changeCommitment !== 'function') {
    throw new Error('Allocations are not available in this version. Update HRS Desktop and try again.')
  }
  return api as CommitmentApi
}

function withTimeout<T>(work: Promise<T>, ms: number, message: string): Promise<T> {
  let timer = 0
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = window.setTimeout(() => {
      const error = new Error(message)
      error.name = TIMEOUT
      reject(error)
    }, ms)
  })
  return Promise.race([work, timeout]).finally(() => window.clearTimeout(timer))
}

const explain = (error: unknown, fallback: string) =>
  plainMessage(error instanceof Error ? error.message : typeof error === 'string' ? error : '', fallback)

// A scope is usable only when every part is present; anything else is treated as signed out.
function scopeKeyOf(scope: CommitmentScope | null | undefined) {
  if (!scope) return ''
  const profileId = clean(scope.profileId)
  const url = clean(scope.url)
  const session = clean(scope.session)
  return profileId && url && session ? JSON.stringify([profileId, url, session]) : ''
}

function parseCommitment(value: unknown): Commitment | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  const id = clean(row.id)
  const profileId = clean(row.profileId)
  const customer = clean(row.customer)
  const percent = typeof row.percent === 'number' && Number.isFinite(row.percent) ? row.percent : 0
  const start = row.start
  const end = row.end === null || row.end === undefined || row.end === '' ? null : row.end
  if (!id || !profileId || !customer || percent <= 0 || !isDay(start)) return null
  if (end !== null && (!isDay(end) || end < start)) return null
  return { id, profileId, customer, project: clean(row.project), percent, start, end }
}

function readRows(reply: unknown): { rows: Commitment[]; skipped: number } {
  const list = reply && typeof reply === 'object' ? (reply as { rows?: unknown }).rows : undefined
  if (!Array.isArray(list)) throw new Error(BAD_REPLY)
  const rows: Commitment[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const item of list) {
    const row = parseCommitment(item)
    if (!row || seen.has(row.id)) {
      skipped += 1
      continue
    }
    seen.add(row.id)
    rows.push(row)
  }
  return { rows, skipped }
}

function parseCatalog(reply: unknown, key: string): Catalog {
  const list = reply && typeof reply === 'object' ? (reply as { people?: unknown }).people : undefined
  if (!Array.isArray(list)) throw new Error(BAD_REPLY)
  const { rows, skipped } = readRows(reply)
  const people = new Map<string, Person>()
  for (const item of list) {
    const person = (item ?? {}) as { id?: unknown; name?: unknown; employeeId?: unknown }
    const id = clean(person.id)
    if (!id || people.has(id)) continue
    const employeeId = String(person.employeeId ?? '').trim()
    people.set(id, { id, name: clean(person.name) || 'Unnamed employee', employeeId: /^\d+$/.test(employeeId) ? employeeId : '' })
  }
  // Fail closed: an allocation outside the verified people list is never shown or editable.
  const scoped = rows.filter(row => people.has(row.profileId))
  return {
    key,
    rows: scoped,
    people: Array.from(people.values()).sort((a, b) => a.name.localeCompare(b.name)),
    skipped: skipped + (rows.length - scoped.length),
  }
}

function sameRows(a: Commitment[], b: Commitment[]) {
  return (
    a.length === b.length &&
    a.every((row, index) => {
      const other = b[index]
      return (
        other.id === row.id && other.profileId === row.profileId && other.customer === row.customer && other.project === row.project &&
        other.percent === row.percent && other.start === row.start && other.end === row.end
      )
    })
  )
}

function parsePercent(value: string): number | null {
  // Up to two decimals, as stored (numeric(5,2), above 0 and at most 100). A decimal comma is accepted.
  const digits = value.trim().replace(',', '.')
  if (!/^(?:\d{1,3}(?:\.\d{0,2})?|\.\d{1,2})$/.test(digits)) return null
  const percent = Number(digits)
  return percent > 0 && percent <= 100 ? percent : null
}
const PERCENT_HINT = 'Enter a percentage above 0 and up to 100, with at most two decimals.'

// One person's recent clients, read on demand through their own channel; a build without it fails closed.
async function loadRecentProjects(scope: CommitmentScope, profileId: string): Promise<ProjectOption[]> {
  const api = window.hrs
  if (!api || typeof api.getCommitmentProjects !== 'function') throw new Error('Recent customers are not available in this version.')
  const reply = await withTimeout(api.getCommitmentProjects(scope, profileId), LOAD_TIMEOUT_MS, 'Loading the recent customers took too long.')
  if (!Array.isArray(reply)) throw new Error(BAD_REPLY)
  const byKey = new Map<string, ProjectOption>()
  for (const item of reply) {
    const entry = (item ?? {}) as { customer?: unknown; project?: unknown }
    const customer = clean(entry.customer)
    if (!customer) continue
    const project = clean(entry.project) || customer
    const optionKey = getSharedProjectKey(customer, project)
    if (!byKey.has(optionKey)) byKey.set(optionKey, { key: optionKey, customer, project })
  }
  return byKey.size ? Array.from(byKey.values()) : NO_OPTIONS
}

// Clients are keyed by their folded name (NFKC, case and spacing), each with its distinct projects.
function groupClients(options: ProjectOption[]): ClientOption[] {
  const byClient = new Map<string, ClientOption>()
  for (const option of options) {
    const key = fold(option.customer)
    if (!key) continue
    const client = byClient.get(key) ?? { key, customer: option.customer, projects: [] }
    if (!client.projects.some(item => fold(item.project) === fold(option.project))) client.projects.push(option)
    byClient.set(key, client)
  }
  const clients = Array.from(byClient.values())
  for (const client of clients) client.projects.sort((a, b) => a.project.localeCompare(b.project))
  return clients.sort((a, b) => a.customer.localeCompare(b.customer))
}

// Client-side checks only save a round trip; the IPC layer and the database remain the authority.
function checkAdd(profileId: string, draft: Draft, options: ProjectOption[], rows: Commitment[], today: string): { error: string } | { value: CommitmentInput } {
  let customer = ''
  let project = ''
  if (draft.choice === MANUAL) {
    customer = draft.customer.replace(/\s+/g, ' ').trim()
    if (!customer) return { error: 'Enter the customer name.' }
    project = draft.project.replace(/\s+/g, ' ').trim() || customer
    const typedKey = getSharedProjectKey(customer, project)
    // A typed name keeps the spelling this person already has it under, in a recent report or an allocation.
    const known = options.find(option => option.key === typedKey) ?? rows.find(row => getSharedProjectKey(row.customer, row.project) === typedKey)
    if (known) {
      customer = known.customer
      project = known.project || known.customer
    }
  } else {
    const client = groupClients(options).find(item => item.key === draft.client)
    if (!client) return { error: 'Choose a customer, or "Other customer or project" to type one.' }
    // Always an explicit pick from this client's own list; a lone project is recorded when its client is chosen, never implied later.
    const picked = client.projects.find(option => option.key === draft.choice)
    if (!picked) return { error: 'Choose a project for this customer.' }
    customer = picked.customer
    project = picked.project
  }
  const percent = parsePercent(draft.percent)
  if (percent === null) return { error: PERCENT_HINT }
  if (!isDay(draft.start)) return { error: 'Pick a start date.' }
  const end = draft.end ? draft.end : null
  if (end !== null && !isDay(end)) return { error: 'Pick a valid last day, or leave it empty.' }
  if (end !== null && end < draft.start) return { error: 'The last day must be on or after the start date.' }
  const key = getSharedProjectKey(customer, project)
  const same = rows.filter(row => getSharedProjectKey(row.customer, row.project) === key)
  // Same rule as the database: only a person's first allocation to a project may start in the past.
  if (draft.start < today && same.length > 0) {
    return { error: `This person already has an allocation for this project, so a new one can't start in the past. Start ${dayWords(today, today)} or later.` }
  }
  const clash = same.find(row => overlaps(draft.start, end, row))
  if (clash) {
    const when = rangeWords(clash.start, clash.end, today)
    return { error: `This project already has an allocation ${clash.end === null ? when : `for ${when}`}. End that one first, or start after it.` }
  }
  return { value: { profileId, customer, project, percent, start: draft.start, end } }
}

// Mirrors the database: the inclusive last day is today or later, and an existing last day can only move earlier.
function checkEnd(row: Commitment, date: string, today: string) {
  if (!isDay(date)) return 'Pick the last day.'
  if (row.start > today && date < row.start) return `The last day can't be before the start, ${dayWords(row.start, today)}.`
  if (date < today) return `Past days are locked. Pick ${dayWords(today, today)} or later.`
  if (date === row.end) return 'That is already the last day.'
  if (row.end !== null && date > row.end) return `An allocation can't be extended past ${dayWords(row.end, today)}. Pick an earlier day, or add a new allocation after it.`
  return ''
}

function checkReplace(row: Commitment, editor: Editor, today: string): { error: string } | { percent: number } {
  const percent = parsePercent(editor.percent)
  if (percent === null) return { error: PERCENT_HINT }
  if (percent === row.percent) return { error: `It is already ${formatPercent(row.percent)}. Enter a different percentage.` }
  if (!isDay(editor.date)) return { error: 'Pick the effective date.' }
  if (row.start > today && editor.date < row.start) return { error: `It can't take effect before the start, ${dayWords(row.start, today)}.` }
  if (editor.date < today) return { error: `Past days are locked. Pick ${dayWords(today, today)} or later.` }
  if (row.end !== null && editor.date > row.end) return { error: `This allocation ends ${dayWords(row.end, today)}. Pick that day or earlier.` }
  return { percent }
}

/**
 * The signed-in reporter's own commitments. Nothing is requested without a complete scope, and rows are only
 * ever returned for the exact scope and revision they were fetched for: an account switch, a revision bump or
 * a failed read all yield an empty list, never the previous one.
 */
export function useMyCommitments(scope: CommitmentScope | null, revision: number): { rows: Commitment[]; error: string; loading: boolean; retry: () => void } {
  const key = scopeKeyOf(scope)
  const scopeRef = useRef(scope)
  scopeRef.current = scope
  const [state, setState] = useState<OwnState>(IDLE)
  const [attempt, setAttempt] = useState(0)
  const startedAt = useRef(0)

  useEffect(() => {
    const current = scopeRef.current
    if (!key || !current) {
      setState(IDLE)
      return undefined
    }
    let cancelled = false
    startedAt.current = Date.now()
    // A background refresh keeps what is already valid for this scope and revision; anything else starts empty.
    setState(prev => (prev.key === key && prev.revision === revision && !prev.error ? prev : { key, revision, rows: NO_ROWS, error: '', loading: true }))
    void (async () => {
      let next: OwnState
      try {
        const reply = await withTimeout(commitmentApi().getCommitments(current, false), LOAD_TIMEOUT_MS, 'Loading your goals took too long.')
        const own = clean(current.profileId).toLowerCase()
        // Own rows only: anything addressed to another profile is dropped, whatever the reply contains.
        const rows = readRows(reply).rows.filter(row => row.profileId.toLowerCase() === own)
        next = { key, revision, rows: rows.length ? rows : NO_ROWS, error: '', loading: false }
      } catch (caught) {
        next = { key, revision, rows: NO_ROWS, error: explain(caught, 'Your goals could not be loaded.'), loading: false }
      }
      if (cancelled) return
      setState(prev => {
        if (prev.key !== key || prev.revision !== revision || next.error || !sameRows(prev.rows, next.rows)) return next
        // Unchanged data keeps its identity so memoised consumers do not recompute on every refresh.
        return prev.loading || prev.error ? { ...next, rows: prev.rows } : prev
      })
    })()
    return () => {
      cancelled = true
    }
  }, [key, revision, attempt])

  useEffect(() => {
    if (!key) return undefined
    const refresh = () => {
      if (document.visibilityState === 'hidden' || Date.now() - startedAt.current < REFRESH_GAP_MS) return
      startedAt.current = Date.now()
      setAttempt(value => value + 1)
    }
    const timer = window.setInterval(refresh, REFRESH_MS)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [key])

  const fresh = Boolean(key) && state.key === key && state.revision === revision
  const rows = fresh ? state.rows : NO_ROWS
  const error = fresh ? state.error : ''
  const loading = Boolean(key) && (!fresh || state.loading)
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return useMemo(() => ({ rows, error, loading, retry }), [rows, error, loading, retry])
}

/** One commitment of the month: my hours against my allocation. The mark on the bar is where they should be by now, the lighter part is already reported for later days. When the month is over nothing is left any more: it is short. */
export function CommitmentMeter({ goal, names, pace, over }: { goal: Goal; names: string[]; pace: string; over: boolean }) {
  const target = amount(goal.target)
  const actual = amount(goal.actual)
  const expected = amount(goal.expected)
  const future = amount(goal.future)
  const daysLeft = amount(goal.daysLeft)
  const percent = amount(goal.percent)
  const status = typeof goal.status === 'string' ? goal.status : ''
  const label = `My goal for ${names.join(' / ')}`
  // Multiply before dividing, and show 100% only once the target is really reached.
  const rawPct = target > 0 ? (actual * 100) / target : null
  const pct = rawPct === null ? null : rawPct < 100 ? Math.min(99, Math.round(rawPct)) : Math.round(rawPct)
  const fillPct = rawPct === null ? 0 : Math.min(100, rawPct)
  const plannedPct = target > 0 ? Math.min(100 - fillPct, (future * 100) / target) : 0
  const pacePct = target > 0 && expected > 0 && expected < target ? (expected * 100) / target : null
  const remaining = Math.max(0, target - actual)
  const days = Math.max(0.1, Math.round(daysLeft * 10) / 10)
  const value = `${clock(actual)} / ${clock(target)}`
  const rest = over ? 'short of the goal' : `left${daysLeft > 0 ? `, about ${days} workday${days === 1 ? '' : 's'}` : ''}`
  const facts = [
    percent > 0 ? `${formatPercent(percent)} allocation` : '',
    remaining > 0 ? `${clock(remaining)} ${rest}` : '',
    future > 0 ? `${clock(future)} reported for later days` : ''
  ].filter(Boolean)
  return (
    <div className="commitment-meter">
      <div className="tu-row">
        <Names names={names} />
        <span className="tu-end tu-num">{value}{pct !== null && <span className="tu-muted commitment-meter-percent">{pct}%</span>}</span>
      </div>
      {pct === null ? (
        <span className="tu-bar" role="img" aria-label={`${label}: no target hours this month`} />
      ) : (
        <span
          className={`commitment-meter-track${status === 'Behind' ? ' is-warn' : status === 'Complete' ? ' is-ok' : ''}`}
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, pct)}
          aria-valuetext={`${value}, ${pct}%${status ? `, ${status}` : ''}${future > 0 ? `, ${clock(future)} reported for later days` : ''}`}
        >
          <span className="tu-bar"><i style={{ width: `${fillPct}%` }} />{plannedPct > 0 && <i className="is-planned" style={{ width: `${plannedPct}%` }} />}</span>
          {pacePct !== null && <span className="commitment-meter-pace" style={{ insetInlineStart: `${pacePct}%` }} />}
        </span>
      )}
      <p className="tu-small tu-muted">
        {status && <span className={status === 'Behind' ? 'tu-warn' : undefined}>{status}{facts.length ? ' · ' : ''}</span>}
        {facts.join(' · ')}
      </p>
      {pace && <p className="tu-small tu-muted">{pace}</p>}
    </div>
  )
}

function AllocationItem(props: {
  row: Commitment
  rows: Commitment[]
  today: string
  editor: Editor | null
  busy: boolean
  issue: string
  onEditor: (editor: Editor | null) => void
  onIssue: (at: string, message: string) => void
  onRun: RunChange
}) {
  const { row, rows, today, editor, busy, issue, onEditor, onIssue, onRun } = props
  const phase = phaseOf(row, today)
  const names = namesOf(row.customer, row.project)
  const name = names.join(' / ')
  // History is immutable: nothing may take effect before today, or before a start that is still ahead.
  const floor = row.start > today ? row.start : today
  const editing = phase !== 'ended' && editor && editor.id === row.id ? editor : null
  const opener = useRef<HTMLButtonElement | null>(null)
  const isEditing = Boolean(editing)
  useEffect(() => { if (!isEditing) keepFocus(opener.current) }, [isEditing])
  const toggle = (kind: Editor['kind']) => glide(() => {
    onIssue(row.id, '')
    onEditor(editing && editing.kind === kind ? null : { id: row.id, kind, date: kind === 'end' && row.end !== null ? row.end : floor, percent: '' })
  })
  const patch = (change: Partial<Editor>) => {
    if (!editing) return
    onIssue(row.id, '')
    onEditor({ ...editing, ...change })
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!editing || busy) return
    const now = israelToday()
    if (editing.kind === 'cancel') {
      if (row.start <= now) {
        onIssue(row.id, 'This allocation has already started, so it can only be ended.')
        return
      }
      onRun(row.id, { kind: 'cancel', id: row.id }, 'The upcoming allocation is cancelled.')
      return
    }
    if (editing.kind === 'end') {
      const message = checkEnd(row, editing.date, now)
      if (message) {
        onIssue(row.id, message)
        return
      }
      onRun(row.id, { kind: 'end', id: row.id, end: editing.date }, `The allocation now ends ${dayWords(editing.date, now)}.`)
      return
    }
    const checked = checkReplace(row, editing, now)
    if ('error' in checked) {
      onIssue(row.id, checked.error)
      return
    }
    onRun(row.id, { kind: 'replace', id: row.id, start: editing.date, percent: checked.percent }, `Now ${formatPercent(checked.percent)} from ${dayWords(editing.date, now)}.`)
  }
  const newPercent = editing && editing.kind === 'replace' ? parsePercent(editing.percent) : null
  const effective = editing && isDay(editing.date) ? editing.date : ''
  const projected = newPercent !== null && effective ? totalOn(rows, effective, row.id) + newPercent : null
  const preview =
    newPercent === null || !effective
      ? ''
      : effective <= row.start
        ? `Replaces ${formatPercent(row.percent)} with ${formatPercent(newPercent)} from the first day, ${dayWords(row.start, today)}.`
        : `Keeps ${formatPercent(row.percent)} through ${dayWords(shiftDay(effective, -1), today)}, then ${formatPercent(newPercent)} from ${dayWords(effective, today)}.`
  const action = (kind: Editor['kind'], word: string) => (
    <button type="button" className="tu-link" aria-label={`${word} for ${name}`} aria-expanded={editing?.kind === kind} disabled={busy} onClick={event => { opener.current = event.currentTarget; toggle(kind) }}>
      {word}
    </button>
  )

  return (
    <li className={`tu-item commitments-row is-${phase}`}>
      <div className="tu-row">
        <Names names={names} whole={isEditing} />
        {/* What does not count today is as quiet as its dates. */}
        <span className={`tu-end tu-num${phase === 'active' ? '' : ' tu-muted'}`}>{formatPercent(row.percent)}</span>
      </div>
      <div className="commitments-under">
        <span className="tu-muted">{phase === 'upcoming' && <span className="commitments-sr">upcoming, </span>}{rangeWords(row.start, row.end, today)}</span>
        {phase !== 'ended' && (
          <span className="commitments-actions">
            {action('replace', 'Change %')}
            {action('end', row.end === null ? 'End' : 'Change end')}
            {phase === 'upcoming' && action('cancel', 'Cancel')}
          </span>
        )}
      </div>
      {editing && (
        <form className="commitments-editor" onSubmit={submit} noValidate aria-label={`${editing.kind === 'replace' ? 'Change percentage' : editing.kind === 'end' ? 'Set last day' : 'Cancel allocation'} for ${name}`}>
          {editing.kind === 'replace' && (
            <>
              <div className="commitments-fields">
                <label className="tu-field is-narrow">
                  <small>New %</small>
                  <input type="text" inputMode="decimal" maxLength={6} autoComplete="off" autoFocus placeholder={String(row.percent)} value={editing.percent} disabled={busy} onChange={event => patch({ percent: event.target.value })} />
                </label>
                <When type="date" label="Effective from" min={floor} max={row.end ?? undefined} value={editing.date} disabled={busy} onChange={date => patch({ date })} />
              </div>
              {preview && <p className="tu-small tu-muted">{preview}</p>}
              {projected !== null && isOver(projected) && (
                <p className="tu-small tu-warn" role="note">That makes {formatPercent(projected)} on {dayWords(effective, today)}. Save only if it is intended.</p>
              )}
            </>
          )}
          {editing.kind === 'end' && (
            <When type="date" label="Last day, inclusive" min={floor} max={row.end ?? undefined} autoFocus value={editing.date} disabled={busy} onChange={date => patch({ date })} />
          )}
          {editing.kind === 'cancel' && <p>Cancel this allocation before it starts?</p>}
          {issue && <p className="tu-bad" role="alert">{issue}</p>}
          <div className="commitments-buttons">
            <button type="submit" className={editing.kind === 'cancel' ? 'tu-btn is-bad' : 'tu-go'} disabled={busy}>
              {busy ? 'Saving…' : editing.kind === 'replace' ? 'Save change' : editing.kind === 'end' ? 'Set last day' : 'Cancel allocation'}
            </button>
            <button type="button" className="tu-btn" disabled={busy} onClick={() => toggle(editing.kind)}>
              {editing.kind === 'cancel' ? 'Keep it' : 'Discard'}
            </button>
          </div>
        </form>
      )}
      {!editing && issue && <p className="tu-bad commitments-issue" role="alert">{issue}</p>}
    </li>
  )
}

function AddAllocation(props: {
  person: PersonView
  options: ProjectOption[]
  recent: RecentState
  draft: Draft
  today: string
  busy: boolean
  issue: string
  onDraft: (draft: Draft) => void
  onIssue: (at: string, message: string) => void
  onRetry: () => void
  onRun: RunChange
}) {
  const { person, options, recent, draft, today, busy, issue, onDraft, onIssue, onRetry, onRun } = props
  const clients = useMemo(() => groupClients(options), [options])
  const set = (change: Partial<Draft>) => {
    onIssue(ADD, '')
    onDraft({ ...draft, ...change })
  }
  // Options are addressed by position in the DOM and by canonical key in state, so a refresh can never retarget the choice.
  const clientIndex = draft.choice === MANUAL ? -1 : clients.findIndex(item => item.key === draft.client)
  const client = clientIndex >= 0 ? clients[clientIndex] : null
  const projectIndex = client ? client.projects.findIndex(option => option.key === draft.choice) : -1
  const single = client && client.projects.length === 1 && projectIndex === 0 ? client.projects[0] : null
  const chooseClient = (value: string) => {
    const next = value === '' || value === MANUAL ? undefined : clients[Number(value)]
    // Changing the client clears the project; a lone project is recorded as the pick, so a refresh can never swap it for another.
    set({ choice: value === MANUAL ? MANUAL : next && next.projects.length === 1 ? next.projects[0].key : '', client: next ? next.key : '' })
  }
  const chooseProject = (value: string) => {
    const option = value === '' || !client ? undefined : client.projects[Number(value)]
    set({ choice: option ? option.key : '' })
  }
  const percent = parsePercent(draft.percent)
  const end = isDay(draft.end) ? draft.end : null
  const backdated = isDay(draft.start) && draft.start < today
  const checkDay = !isDay(draft.start) ? '' : backdated && (end === null || end >= today) ? today : draft.start
  const projected = percent !== null && checkDay ? totalOn(person.rows, checkDay) + percent : null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const checked = checkAdd(person.id, draft, options, person.rows, israelToday())
    if ('error' in checked) {
      onIssue(ADD, checked.error)
      return
    }
    onRun(ADD, { kind: 'add', value: checked.value }, `Allocation added: ${formatPercent(checked.value.percent)} from ${dayWords(checked.value.start, israelToday())}.`)
  }

  return (
    <form className="commitments-add" onSubmit={submit} noValidate aria-label="New allocation">
      <label className="tu-field field-choice">
        <small>Customer of this or last month</small>
        <select className={draft.choice === MANUAL || clientIndex >= 0 ? undefined : 'is-empty'} value={draft.choice === MANUAL ? MANUAL : clientIndex >= 0 ? String(clientIndex) : ''} disabled={busy} onChange={event => chooseClient(event.target.value)}>
          <option value="">Choose a customer</option>
          {clients.map((item, position) => (
            <option key={item.key} value={String(position)} dir="auto">{item.customer}</option>
          ))}
          <option value={MANUAL}>Other customer or project…</option>
        </select>
      </label>
      {client && !single && (
        <label className="tu-field field-choice">
          <small>Project</small>
          <select value={projectIndex >= 0 ? String(projectIndex) : ''} disabled={busy} onChange={event => chooseProject(event.target.value)}>
            <option value="">Choose a project</option>
            {client.projects.map((option, position) => (
              <option key={option.key} value={String(position)} dir="auto">{option.project}</option>
            ))}
          </select>
        </label>
      )}
      {recent === 'loading' ? (
        <p className="tu-small tu-muted" role="status">Loading the customers…</p>
      ) : recent === 'failed' ? (
        <p className="tu-small tu-muted" role="status">
          The customers of this and last month could not be loaded. <button type="button" className="tu-link" onClick={onRetry}>Try again</button>
        </p>
      ) : !clients.length ? (
        <p className="tu-small tu-muted">No customer was reported this month or last month. Choose Other to type one.</p>
      ) : single && fold(single.project) !== fold(single.customer) ? (
        <p className="tu-small tu-muted">Project: <bdi dir="auto">{single.project}</bdi></p>
      ) : null}
      {draft.choice === MANUAL && (
        <div className="commitments-fields">
          <label className="tu-field">
            <small>Customer</small>
            <input type="text" dir="auto" maxLength={120} autoComplete="off" value={draft.customer} disabled={busy} onChange={event => set({ customer: event.target.value })} />
          </label>
          <label className="tu-field">
            <small>Project, optional</small>
            <input type="text" dir="auto" maxLength={120} autoComplete="off" placeholder="Same as customer" value={draft.project} disabled={busy} onChange={event => set({ project: event.target.value })} />
          </label>
        </div>
      )}
      <div className="commitments-fields">
        <label className="tu-field is-narrow">
          <small>%</small>
          <input type="text" inputMode="decimal" maxLength={6} autoComplete="off" placeholder="50" value={draft.percent} disabled={busy} onChange={event => set({ percent: event.target.value })} />
        </label>
        <When type="date" label="Start" value={draft.start} disabled={busy} onChange={start => set({ start })} />
        <When type="date" label="Last day, optional" min={isDay(draft.start) ? draft.start : undefined} value={draft.end} disabled={busy} onChange={end => set({ end })} />
      </div>
      {(percent !== null || backdated) && (
        <p className="tu-small tu-muted">
          {percent !== null ? `${formatPercent(percent)} is ${formatFte(percent)}. ` : ''}{backdated ? 'It counts from this day in the past.' : ''}
        </p>
      )}
      {projected !== null && isOver(projected) && (
        <p className="tu-small tu-warn" role="note">That makes {formatPercent(projected)} on {dayWords(checkDay, today)}. Add it only if that is intended.</p>
      )}
      {issue && <p className="tu-bad" role="alert">{issue}</p>}
      <button type="submit" className="tu-go" disabled={busy}>{busy ? 'Saving…' : 'Add allocation'}</button>
    </form>
  )
}

type PanelState = {
  today: string
  options: ProjectOption[]
  recent: RecentState
  editor: Editor | null
  draft: Draft
  history: boolean
  /** Whether the form for a new allocation is open where it is not always shown. */
  adding: boolean
  busy: boolean
  issue: Issue | null
  onEditor: (editor: Editor | null) => void
  onDraft: (draft: Draft) => void
  onHistory: (open: boolean) => void
  onAdding: (open: boolean) => void
  onIssue: (at: string, message: string) => void
  onRetry: () => void
  onRun: RunChange
}

function PersonPanel(props: PanelState & { id: string; person: PersonView; /** The form for a new allocation waits behind a link. */ compact?: boolean }) {
  const { id, person, compact, today, options, recent, editor, draft, history, adding, busy, issue, onEditor, onDraft, onHistory, onAdding, onIssue, onRetry, onRun } = props
  const current = person.rows.filter(row => phaseOf(row, today) !== 'ended').sort(byStart)
  const ended = person.rows.filter(row => phaseOf(row, today) === 'ended').sort(byEndDesc)
  const issueFor = (at: string) => (issue && issue.at === at ? issue.message : '')
  // A failure about an allocation that is no longer listed still has to be visible somewhere.
  const orphan = issue && issue.at !== ADD && !person.rows.some(row => row.id === issue.at) ? issue.message : ''
  const item = (row: Commitment) => (
    <AllocationItem key={row.id} row={row} rows={person.rows} today={today} editor={editor} busy={busy} issue={issueFor(row.id)} onEditor={onEditor} onIssue={onIssue} onRun={onRun} />
  )
  const adder = (
    <AddAllocation person={person} options={options} recent={recent} draft={draft} today={today} busy={busy} issue={issueFor(ADD)} onDraft={onDraft} onIssue={onIssue} onRetry={onRetry} onRun={onRun} />
  )
  return (
    <div id={id} className="commitments-panel" role="group" aria-label={`Allocations of ${person.name}`}>
      {isOver(person.total) && <p className="tu-small tu-warn" role="note">More than 100% today. Check that it is intended.</p>}
      {orphan && <p className="tu-bad" role="alert">{orphan}</p>}
      {current.length > 0 ? (
        <ul className="commitments-rows" aria-label="Current and upcoming allocations">{current.map(item)}</ul>
      ) : (
        <p className="tu-muted commitments-none">No current or upcoming allocations</p>
      )}
      {ended.length > 0 && (
        <div className="tu-item">
          <button type="button" className="tu-open" aria-expanded={history} onClick={() => glide(() => onHistory(!history))}>
            <span>Ended allocations</span>
            <span className="tu-end tu-num tu-muted">{ended.length}</span>
            <span className="tu-chevron is-end" aria-hidden="true" />
          </button>
          {history && <div className="commitments-opened"><ul className="commitments-rows" aria-label="Ended allocations">{ended.map(item)}</ul></div>}
        </div>
      )}
      {compact ? (
        <div className="tu-item">
          <button type="button" className="tu-open commitments-link is-add" aria-expanded={adding} disabled={busy} onClick={() => glide(() => onAdding(!adding))}>
            <span>Add an allocation</span>
            <span className="tu-end" />
            <span className="tu-chevron is-end" aria-hidden="true" />
          </button>
          {adding && <div className="commitments-opened">{adder}</div>}
        </div>
      ) : (
        <div className="tu-item">
          <p className="commitments-new"><strong>New allocation</strong></p>
          {adder}
        </div>
      )}
    </div>
  )
}

export type CommitmentManager = {
  /** The accounts of the manager's scope, or null until they were read for this very scope. */
  people: PersonView[] | null
  loading: boolean
  /** A change is being saved: another person must not be opened now. */
  busy: boolean
  error: string
  notice: string
  skipped: number
  reload: () => void
  panel: PanelState
}

/**
 * Every account's allocations, and all that can be changed about them. The list is read with manage=true, is tagged
 * with the scope it was read for, and is dropped on any scope change or failed read. Use it only while the verified
 * manager role holds; unmounting discards everything in flight. `selected` is the one account that is open: only its
 * recent clients are read, and nothing typed for one account can be sent for another.
 */
export function useCommitmentManager(scope: CommitmentScope | null, selected: string, onChanged: () => void): CommitmentManager {
  const key = scopeKeyOf(scope)
  const today = useIsraelToday()
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [stored, setEntry] = useState<Entry>(() => blankEntry(selected))
  const entry = useMemo(() => (stored.account === selected ? stored : blankEntry(selected)), [stored, selected])
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState<Recent>(NO_RECENT)
  const [recentTry, setRecentTry] = useState(0)
  const live = useRef({ scope, key, selected, onChanged })
  live.current = { scope, key, selected, onChanged }
  const epoch = useRef(0)
  const loadTicket = useRef(0)
  const loadedAt = useRef(0)
  const busyRef = useRef(false)

  const patch = useCallback((change: Partial<Entry>) => {
    const { selected: account } = live.current
    setEntry(prev => ({ ...(prev.account === account ? prev : blankEntry(account)), ...change }))
  }, [])

  const load = useCallback(async () => {
    const { scope: current, key: startedKey } = live.current
    const startedEpoch = epoch.current
    const ticket = ++loadTicket.current
    const isCurrent = () => epoch.current === startedEpoch && loadTicket.current === ticket
    if (!startedKey || !current) {
      setCatalog(null)
      setLoading(false)
      setError(UNVERIFIED)
      return
    }
    loadedAt.current = Date.now()
    setLoading(true)
    setError('')
    try {
      const reply = await withTimeout(commitmentApi().getCommitments(current, true), LOAD_TIMEOUT_MS, 'Loading allocations took too long. Check the connection, then refresh.')
      if (!isCurrent()) return
      setCatalog(parseCatalog(reply, startedKey))
      setRecentTry(value => value + 1) // A fresh catalog is a new data identity: recent clients are re-read for the open person.
    } catch (caught) {
      if (!isCurrent()) return
      // Fail closed: nothing fetched earlier stays visible or editable after a failed manager read.
      setCatalog(null)
      setEntry(prev => ({ ...prev, editor: null }))
      setError(explain(caught, 'The allocations could not be loaded.'))
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }, [])

  // A scope change starts from nothing: no rows and no typed values cross over.
  useEffect(() => {
    epoch.current += 1
    setCatalog(null)
    setLoading(false)
    setError('')
    setEntry(blankEntry(live.current.selected))
    if (key) void load()
    return () => {
      epoch.current += 1
    }
  }, [key, load])

  // Returning to the tray re-verifies the manager read instead of trusting a list that may be stale.
  useEffect(() => {
    if (!key) return undefined
    const recheck = () => {
      if (busyRef.current || Date.now() - loadedAt.current < REFRESH_GAP_MS) return
      void load()
    }
    window.addEventListener('focus', recheck)
    return () => window.removeEventListener('focus', recheck)
  }, [key, load])

  useEffect(() => {
    if (!entry.notice) return undefined
    const timer = window.setTimeout(() => patch({ notice: '' }), NOTICE_MS)
    return () => window.clearTimeout(timer)
  }, [entry.notice, patch])

  const report = useCallback((at: string, message: string) => patch({ issue: message ? { at, message } : null }), [patch])

  const run = useCallback<RunChange>(
    (at, change, done) => {
      // The ref closes the gap a state update leaves open, so a double click can never send the change twice.
      if (busyRef.current) return
      const { scope: current, key: startedKey, selected: account } = live.current
      if (!startedKey || !current) {
        patch({ issue: { at, message: UNVERIFIED } })
        return
      }
      const startedEpoch = epoch.current
      busyRef.current = true
      setBusy(true)
      patch({ issue: null, notice: '' })
      void (async () => {
        let failure = ''
        let unconfirmed = false
        try {
          await withTimeout(
            commitmentApi().changeCommitment(current, change),
            CHANGE_TIMEOUT_MS,
            'No answer came in time. Check in the list whether the change was saved before you try again.',
          )
        } catch (caught) {
          unconfirmed = caught instanceof Error && caught.name === TIMEOUT
          failure = explain(caught, 'The change was not saved. Check the list, then try again.')
        }
        if (!failure || unconfirmed) {
          try {
            live.current.onChanged()
          } catch {
            // The saved change stands; the parent refresh is best effort.
          }
        }
        if (epoch.current === startedEpoch) {
          setEntry(prev => {
            if (prev.account !== account) return prev
            if (failure) return { ...prev, issue: { at, message: failure } }
            return { ...prev, editor: null, notice: done, ...(change.kind === 'add' ? { adding: false, draft: emptyDraft(israelToday()) } : null) }
          })
          // Refresh either way: after a rejection the list on screen may be what was out of date.
          await load()
        }
        busyRef.current = false
        setBusy(false)
      })()
    },
    [load, patch],
  )

  // Only a catalog fetched for the current scope is ever rendered.
  const data = catalog && key && catalog.key === key ? catalog : null
  const people = useMemo<PersonView[] | null>(
    () =>
      data &&
      data.people.map(person => {
        const rows = data.rows.filter(row => row.profileId === person.id)
        return { ...person, rows, total: totalOn(rows, today) }
      }),
    [data, today],
  )
  // Recent clients are read on demand for the open, still-verified account only. The result is tagged with the scope,
  // account, Israel month and catalog read it belongs to, so nothing stale is offered after a switch, refresh, failed read or late reply.
  const recentAt = key && selected && !loading && data?.people.some(person => person.id === selected) ? JSON.stringify([key, selected, today.slice(0, 7), recentTry]) : ''
  useEffect(() => {
    const { scope: current } = live.current
    if (!recentAt || !current) {
      setRecent(NO_RECENT)
      return undefined
    }
    let cancelled = false
    setRecent({ at: recentAt, state: 'loading', options: NO_OPTIONS })
    void loadRecentProjects(current, selected).then(
      found => {
        if (cancelled) return
        setRecent({ at: recentAt, state: 'ready', options: found })
        // A project pick the fresh list no longer offers is cleared and asked for again, never re-pointed at another project.
        setEntry(prev =>
          prev.account !== selected || prev.draft.choice === MANUAL || !prev.draft.choice || found.some(option => option.key === prev.draft.choice)
            ? prev
            : { ...prev, draft: { ...prev.draft, choice: '' } },
        )
      },
      () => {
        if (!cancelled) setRecent({ at: recentAt, state: 'failed', options: NO_OPTIONS })
      },
    )
    return () => {
      cancelled = true
    }
  }, [recentAt, selected])
  const recentFresh = Boolean(recentAt) && recent.at === recentAt

  return {
    people, loading, busy, error, notice: entry.notice, skipped: data ? data.skipped : 0,
    reload: () => void load(),
    panel: {
      today, busy, editor: entry.editor, draft: entry.draft, history: entry.history, adding: entry.adding, issue: entry.issue,
      options: recentFresh ? recent.options : NO_OPTIONS, recent: recentFresh ? recent.state : 'loading',
      onEditor: editor => patch({ editor }), onDraft: draft => patch({ draft }), onHistory: history => patch({ history }), onAdding: adding => patch({ adding }),
      onIssue: report, onRetry: () => setRecentTry(value => value + 1), onRun: run,
    },
  }
}

/** What the manager must know about the list itself: a failed read with its retry, the last saved change, hidden records. */
export function AllocationsStatus({ manager }: { manager: CommitmentManager }) {
  const { people, loading, error, notice, skipped, reload } = manager
  return (
    <>
      {error && <div className="tu-note is-bad" role="alert">{error} <button type="button" className="tu-link" disabled={loading} onClick={reload}>Try again</button></div>}
      <p className="tu-ok commitments-notice" role="status" aria-live="polite">{notice && <DoneMark />}{notice}</p>
      {!people && loading && <p className="tu-muted">Loading the allocations…</p>}
      {skipped > 0 && (
        <p className="tu-small tu-muted">
          {skipped} {skipped === 1 ? 'allocation is' : 'allocations are'} hidden because the record could not be read.
        </p>
      )}
    </>
  )
}

/** The allocations of one account, with everything that can be changed about them. */
export function PersonAllocations({ manager, account }: { manager: CommitmentManager; account: string }) {
  const id = useId()
  const person = manager.people?.find(item => item.id === account)
  return (
    <>
      <p className="tu-row">
        <strong>Allocations</strong>
        {person && person.total > 0 && <span className="tu-end tu-num tu-muted">{formatPercent(person.total)} today, {formatFte(person.total)}</span>}
      </p>
      <AllocationsStatus manager={manager} />
      {person && <PersonPanel {...manager.panel} id={id} person={person} compact />}
    </>
  )
}

/** The accounts that cannot be matched with a person of the HRS list for certain. Nothing is lost, and nothing is guessed. */
export function AllocationAccounts(props: {
  manager: CommitmentManager
  accounts: string[]
  open: boolean
  onOpen: (open: boolean) => void
  selected: string
  onSelect: (account: string) => void
}) {
  const { manager, accounts, open, onOpen, selected, onSelect } = props
  const baseId = useId()
  const [query, setQuery] = useState('')
  const { people, loading, busy, panel, reload } = manager
  const listed = useMemo(() => (people ?? []).filter(person => accounts.includes(person.id)), [people, accounts])
  const needle = fold(query)
  const shown = needle ? listed.filter(person => fold(person.name).includes(needle)) : listed
  const overCount = listed.filter(person => isOver(person.total)).length
  return (
    <section className="tu-card commitments" aria-labelledby={`${baseId}-title`}>
      <button type="button" className="tu-open commitments-toggle" aria-expanded={open} aria-controls={open ? `${baseId}-body` : undefined} onClick={() => onOpen(!open)}>
        <span id={`${baseId}-title`} className="tu-title">Accounts without a match</span>
        <span className="tu-end tu-num tu-muted">{overCount > 0 && `${overCount} over 100% · `}{listed.length}</span>
        <span className="tu-chevron is-end" aria-hidden="true" />
      </button>
      {open && (
        <div id={`${baseId}-body`} className="commitments-body">
          <p className="tu-muted">Their employee number is not certain.</p>
          {listed.length > 6 && (
            <label className="tu-field">
              <small>Find a person</small>
              <input type="search" dir="auto" value={query} onChange={event => setQuery(event.target.value)} />
            </label>
          )}
          <p className="tu-row tu-small tu-muted">
            <span>Allocated on {dayWords(panel.today, panel.today)}</span>
            <button type="button" className="tu-link tu-end" aria-busy={loading} disabled={loading || busy} onClick={reload}>{loading ? 'Refreshing…' : 'Refresh'}</button>
          </p>
          {!shown.length && <p className="tu-muted">No one matches that search.</p>}
          {shown.length > 0 && (
            <ul className="commitments-people" aria-label="Accounts without a match">
              {shown.map((person, index) => {
                const isOpen = person.id === selected
                const over = isOver(person.total)
                const panelId = `${baseId}-person-${index}`
                return (
                  <li key={person.id} className="tu-item">
                    <button type="button" className="tu-open commitments-person-head" aria-expanded={isOpen} aria-controls={isOpen ? panelId : undefined} disabled={busy && !isOpen} onClick={() => onSelect(isOpen ? '' : person.id)}>
                      <Name>{person.name}</Name>
                      <span className={`tu-end tu-num ${over ? 'tu-warn' : 'tu-muted'}`}>
                        {person.total > 0 ? formatPercent(person.total) : 'no allocation'}
                        <span className="commitments-sr">{person.total > 0 ? ` allocated today${over ? ', over 100%' : ''}` : ' today'}</span>
                      </span>
                      <span className="tu-chevron is-end" aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div className="tu-inside">
                        <AllocationsStatus manager={manager} />
                        <PersonPanel {...panel} id={panelId} person={person} />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
