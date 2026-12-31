import type { Guess } from './ai/contract'
import { longComment } from './dayIntegrity'
import type { EditRequest, ExactEdit } from './reportEditDraft'
import { leaveTask } from './smartAbsence'
import { aliasKey, aliasProposal, type AliasBook } from './smartCustomerAliases'
import { namesCustomer, type Route } from './smartLog'
import { DEFAULT_WORK_NOTE, entryDirection, workComment } from './smartNote'
import { freeSlot, type ListRow } from './smartRequest'
import { better, hasRoom, heldBy, hrsClash, placeSlots, type SmartDay, type Span } from './smartSlots'
import { niceDate, niceDates, niceRange } from './niceDates'

// The list of reports under review: what a row is, which days accept it and what still keeps it from being logged.
// Pure: the panel shows it, smartRun.ts saves it, and it lives in the store so that no screen change can lose it.

// flex: the end follows the start by durationMinutes. picked: task set on this row by hand.
// noted: note typed by hand. taught: customer this row's hand-picked task taught for its unknown name.
// held: left unticked only because its task was still open on a day that has reports.
// ask: nothing in the request names a customer, so one common answer fits all such rows.
export type Item = ListRow & {
  on: boolean; noSlot?: boolean; flex?: boolean; picked?: boolean; noted?: boolean; taught?: string; held?: boolean; ask?: boolean
}
export type RowStat = 'saving…' | 'saved' | 'saved, warning' | 'not saved' | 'check HRS' | 'not sent'
export type Batch = {
  items: Item[]
  /** What HRS says about each day, or null while it is still being asked. */
  days: Record<string, SmartDay> | null
  open: number
  phase: 'edit' | 'run' | 'done'
  stat: Record<number, RowStat>
  note: string
  /** Set for a one-click list, which starts without a task. */
  kind?: 'fill' | 'meetings'
  /** Changed by hand. An untouched one-click list can be replaced without asking. */
  touched?: boolean
  /** The rest of a stopped list: its days as they were reviewed, except those that the list itself saved into. */
  was?: Record<string, SmartDay>
  /** What the same text changes in HRS besides. It is due once the list was sent. */
  after?: EditRequest[]
}

type Kind = Exclude<SmartDay, object>
export const DAY_TAG: Record<Kind | 'pending', string> = { pending: 'checking…', pendingCheck: 'no answer yet', free: '', holiday: 'holiday', occupied: 'has reports', unknown: 'unverified' }
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
export const mins = (t: string) => (TIME.test(t) ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN)
export const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const pad = (t: string) => (t.trim() ? t.trim().padStart(5, '0') : '')
export { niceDate, niceDates, niceRange }
export const routeParts = (route: Route) => [route.customerName, route.projectName, route.name, route.issue].filter(Boolean)
// Native <option> cannot contain <bdi>. Isolates belong only in its display
// text, not the value, the work description or a submitted HRS payload.
export const routeText = (route: Route) => routeParts(route)
  .map((part) => (entryDirection(part) === 'rtl' ? '\u2067' : '\u2066') + part + '\u2069').join(' · ')

const seed = (r: ListRow, kind?: Batch['kind']): Item => {
  const it: Item = { ...r, ...(!r.from && !r.to && r.durationMinutes ? { loose: true } : {}), from: pad(r.from), to: pad(r.to), on: true, flex: !pad(r.to) && (r.durationMinutes || 0) > 0,
    // A typed but unknown name (aliasSource) is answered on its own row, which teaches it.
    ask: !r.aliasSource && !r.customerName && !r.candidateIds?.length && (!!kind || !r.routeId) }
  const end = mins(it.from) + Math.round(it.durationMinutes || 0)
  return !it.to && end > mins(it.from) && end < 1440 ? { ...it, to: hhmm(end) } : it
}
// Several reports of one day without a start stand one behind the other.
const inTurn = (rows: ListRow[]) => { const open = rows.filter((r) => !r.from && !r.to && r.durationMinutes); return rows.map((r) => (open.includes(r) && open.some((o) => o !== r && o.date === r.date) ? { turn: 0, ...r } : r)) }
export const newBatch = (rows: ListRow[], kind?: Batch['kind']): Batch =>
  ({ items: (kind ? rows : inTurn(rows)).map((r) => seed(r, kind)), days: null, open: -1, phase: 'edit', stat: {}, note: '', ...(kind ? { kind } : {}) })
/**
 * The rows after a change in words. A meeting stays known as long as its row still has the same times or the same comment.
 * Every meeting is behind one row only, and one that was left out of the change comes last.
 */
export function keepMeetings(was: Item[], rows: ListRow[]): ListRow[] {
  const free = was.filter((o) => o.meeting && !rows.some((row) => row.meeting === o.meeting)).sort((a, b) => Number(b.on) - Number(a.on)), next = [...rows]
  const times = (o: Item, row: ListRow) => o.from === row.from && o.to === row.to, words = (o: Item, row: ListRow) => o.comment === row.comment
  for (const same of [(o: Item, row: ListRow) => times(o, row) && words(o, row), times, words]) next.forEach((row, i) => {
    const at = row.meeting ? -1 : free.findIndex((o) => o.date === row.date && same(o, row))
    if (at >= 0) next[i] = { ...row, meeting: free.splice(at, 1)[0].meeting }
  })
  return next
}
/**
 * A report that moves goes on with the row that is most like its own, and with none when that one was left out. All the rows
 * of the change take part, so that one that only stayed never gets it.
 */
export function keepMoves(was: ListRow[], rows: ListRow[]): ListRow[] {
  const next = [...rows], old = was.filter((o) => !o.moved || !rows.some((row) => row.moved === o.moved)), open = new Set(rows.flatMap((row, i) => (row.moved ? [] : [i])))
  const like = (o: ListRow, row: ListRow) => 2 * Number(o.routeId === row.routeId) + Number(o.date === row.date) + Number(o.from === row.from && o.to === row.to)
    + Number(o.comment === row.comment && o.comment !== DEFAULT_WORK_NOTE)
  for (const same of [5, 4, 3, 2]) for (const i of [...open]) {
    const at = old.findIndex((o) => like(o, next[i]) === same)
    if (at < 0) continue
    const [{ moved }] = old.splice(at, 1)
    open.delete(i)
    if (moved) next[i] = { ...next[i], moved }
  }
  return next
}
/** The days of HRS that are due once these rows are saved: what their text changes there besides, and the old places of those that moved. */
export function following(after: EditRequest[] = [], rows: ListRow[]): EditRequest[] {
  const days = new Map(after.map((day) => [day.date, day]))
  for (const { moved } of rows) if (moved) {
    const day = days.get(moved.date) ?? { date: moved.date, instruction: '', selector: '' }
    days.set(moved.date, { ...day, exact: [...day.exact ?? [], { was: moved.was, remove: true, from: '', to: '', minutes: 0, comment: '', option: '' }] })
  }
  return [...days.values()]
}
/** More days behind the first ones. A report that is meant twice waits once. */
export function joinDays(first: EditRequest[], more: EditRequest[]): EditRequest[] {
  const name = (date: string, { was }: ExactEdit) => date + JSON.stringify(was), known = new Set(first.flatMap((day) => (day.exact ?? []).map((edit) => name(day.date, edit))))
  return [...first, ...more.flatMap((day) => {
    const exact = day.exact?.filter((edit) => !known.has(name(day.date, edit)))
    return exact?.length ? [{ ...day, exact }] : []
  })]
}

// Tasks an unresolved row may take: its candidates, else every task of its recognized customer.
export const eligible = (it: Item, routes: Route[]) => {
  const ids = it.candidateIds ?? []
  return ids.length ? routes.filter((r) => ids.includes(r.id)) : it.customerName ? routes.filter((r) => r.customerName === it.customerName) : []
}
export const custOf = (it: Item, own: Route[]) => it.customerName || (own.length > 0 && own.every((r) => r.customerName === own[0].customerName) ? own[0].customerName : '')
const gkey = (it: Item) => (it.candidateIds?.length ? `${it.customerName || ''}\n${[...it.candidateIds].sort().join('\n')}` : it.customerName || '')
export const len = (it: ListRow) => {
  const d = mins(it.to) - mins(it.from)
  return d > 0 ? d : !it.from && !it.to ? Math.max(0, Math.round(it.durationMinutes || 0)) : 0
}
/** The length of every report that a day holds, in minutes. Undefined when HRS did not say it. */
export const heldOn = (day: SmartDay | undefined) => day === 'free' ? [] :
  day && typeof day === 'object' && day.occupied.every((o) => o.minutes) ? day.occupied.map((o) => o.minutes || 0) : undefined

// A new randomly proposed start is not evidence of a different work report.
const alreadyReported = (day: SmartDay | undefined, it: Item, route?: Route) => {
  if (!day || typeof day !== 'object') return false
  // HRS has the report of this meeting, whatever its words and its task are.
  if (it.meeting && day.reported?.includes(it.meeting)) return true
  if (!route) return false
  if (day.absence && leaveTask(route.name)) return true
  if (it.meeting && day.occupied.some(o => o.from === it.from && o.to === it.to && o.comment?.trim() === it.comment.trim())) return true
  // Several shared tasks can stand on one HRS task. A report of another one of them is not this one.
  return !!it.suggested && !it.more && day.occupied.some(o => o.taskId === route.taskId && (!o.mission || route.taskValue === 'pm-mission:' + o.mission) &&
    o.minutes === len(it) && o.comment?.trim() === it.comment.trim())
}
const spanOf = (it: Item, routes: Route[]): Span => [mins(it.from), mins(it.to), routes.find((r) => r.id === it.routeId)?.taskId]
/** What else stands on the day of this row, in HRS and in the list. */
const beside = ({ items, days }: Batch, i: number, routes: Route[]): Span[] =>
  [...heldBy(days?.[items[i].date]), ...items.filter((o, j) => j !== i && o.date === items[i].date && mins(o.from) < mins(o.to)).map((o) => spanOf(o, routes))]
/** Whether a row may lie over its own task: when nobody named its hours. Typed ones may as well, as long as the day has no other place for them. */
const may = (batch: Batch, i: number, routes: Route[]) => {
  const it = batch.items[i]
  return !!it.loose && !(it.fixed && hasRoom(len(it), beside(batch, i, routes), spanOf(it, routes)[2]))
}
// A day that already has reports keeps a row ticked only when it is proven clear:
// known task, valid times, and no same-task or unverified HRS entry in the way.
function clear(batch: Batch, i: number, routes: Route[]) {
  const it = batch.items[i], day = batch.days?.[it.date], route = routes.find((r) => r.id === it.routeId)
  return day === 'free' || (!!day && typeof day === 'object' && !!route && !alreadyReported(day, it, route) && mins(it.from) < mins(it.to) && !hrsClash(day, route.taskId, it.from, it.to, may(batch, i, routes)))
}

// Which meetings are reported depends on the calendar too, and the shared task on the team data. That is not HRS.
const inHrs = (day: SmartDay) => JSON.stringify(typeof day === 'object' ? { ...day, reported: undefined, occupied: day.occupied.map((o) => ({ ...o, mission: undefined })) } : day)
/** HRS holds something else on this day than when it was reviewed. A day that cannot be read says nothing. */
export const differs = (was: SmartDay | undefined, now: SmartDay | undefined) =>
  !!was && !!now && now !== 'unknown' && inHrs(was) !== inHrs(now)
/** Hours that the app or an engine chose lie over a report of their own task only when the day has nothing better. */
export function settled(batch: Batch, routes: Route[]): Batch {
  const items = [...batch.items]
  batch.items.forEach((it, i) => {
    if (!it.loose || it.fixed || !(mins(it.from) < mins(it.to)) || blockedDay(batch.days?.[it.date])) return
    const start = better(spanOf(it, routes), beside({ ...batch, items }, i, routes))
    if (start !== undefined) items[i] = { ...it, from: hhmm(start), to: hhmm(start + len(it)) }
  })
  return { ...batch, items }
}
/** The draft once HRS answered about its days: times for the rows that have none, and what starts ticked. */
export function checked(batch: Batch, answer: Record<string, SmartDay> | null, routes: Route[], random?: () => number): Batch {
  const days = answer ?? {}, base = batch.items
  const routeOf = (it: Item) => routes.find((r) => r.id === it.routeId)
  let placed = base
  // The missing hours are drawn only when the person asked for random hours (rowsOf says it with a turn).
  if (answer && (batch.kind !== 'fill' || base.some((it) => 'turn' in it))) {
    // Slots are drawn once per preview, from the pristine rows (editing is locked until now).
    try {
      const drawn = placeSlots(base, days, random, Object.fromEntries(routes.map((r) => [r.id, r.taskId] as const)))
      if (drawn.length === base.length) placed = drawn
    } catch { /* times stay manual */ }
  }
  if (batch.kind === 'fill') {
    // Exactly the missing minutes, from nine o'clock or after the last report, one behind the other. Every row counts until it is unticked.
    const timed = placed.filter((it) => it.from || it.to), taskOf = (it: Item) => routeOf(it)?.taskId
    placed = placed.map((it) => {
      if (it.from || it.to) return it
      const day = days[it.date], mine = timed.filter((o) => o.date === it.date).map((o) => ({ from: o.from, to: o.to, taskId: taskOf(o) }))
      const at = freeSlot(mine.length && (day === 'free' || typeof day === 'object') ? { occupied: [...day === 'free' ? [] : day.occupied, ...mine] } : day, Math.round(it.durationMinutes || 0), taskOf(it))
      if (!at) return { ...it, noSlot: true }
      timed.push({ ...it, ...at })
      return { ...it, ...at, noSlot: false }
    })
  }
  const ready = settled({ ...batch, items: placed.map((it) => ({ ...it, from: pad(it.from), to: pad(it.to) })), days }, routes)
  const items = ready.items.map((row, i): Item => {
    const day = days[row.date], route = routeOf(row)
    // Reported another way since the list was reviewed: it is not added on top of that without a new tick.
    if (differs(batch.was?.[row.date], day)) return { ...row, on: false }
    // The user asked for exactly these rows, so they start ticked. A clash shows as soon as the task is known.
    if (batch.kind) return { ...row, on: !alreadyReported(day, row, route) }
    const on = clear(ready, i, routes) && !row.noSlot
    return { ...row, on, held: !on && !route && !row.noSlot && !!day && typeof day === 'object' }
  })
  // Open a row only when it needs something the shared pickers cannot give.
  const open = batch.open >= 0 ? batch.open : items.findIndex((it) => it.on && !blockedDay(days[it.date]) &&
    (!(mins(it.from) < mins(it.to)) || !it.comment.trim() || (!routeOf(it) && !eligible(it, routes).length && !(it.ask && (batch.kind || items.length > 1)))))
  return { ...batch, items, days, open }
}

const blockedDay = (day: SmartDay | undefined) => !(day === 'free' || day === 'occupied' || (!!day && typeof day === 'object'))

// A row that shares the task question of its customer, or of all rows that name none. Rows set by hand are left alone.
const shares = (it: Item, key: string) => gkey(it) === key && !it.picked && (key !== '' || !!it.ask)
/** The task question: once per customer, and once for all rows that name none. */
export function pickers(batch: Batch, routes: Route[]) {
  return Array.from(new Set(batch.items.map(gkey))).map((key) => {
    const own = batch.items.filter((it) => gkey(it) === key), free = own.filter((it) => shares(it, key))
    // A single row is answered in the row itself, unless it came from a one-click list.
    const options = key ? eligible(own[0], routes) : batch.kind || batch.items.length > 1 ? routes : []
    const same = free.length > 0 && free.every((it) => it.routeId === free[0].routeId) && options.some((r) => r.id === free[0].routeId)
    return { key, options, name: key ? custOf(own[0], options) : '', count: free.length, value: same ? free[0].routeId : '' }
  }).filter((g) => g.options.length > 0 && g.count > 0)
}
/** One answer for all rows of a picker. */
export function pickTask(batch: Batch, key: string, id: string, routes: Route[]): Batch {
  return tasked(batch, (it) => (shares(it, key) ? withTask(it, id) : it), routes)
}
const withTask = (it: Item, routeId: string, more: Partial<Item> = {}): Item => sure({ ...it, routeId, ...more }, 'task')
/** Every choice of a task. A row that waited only for it is ticked when its day is clear for it. */
function tasked(batch: Batch, each: (it: Item, i: number) => Item, routes: Route[]): Batch {
  const next = settled(change(batch, each), routes)
  return { ...next, items: next.items.map((it, i) => it.held && it.routeId && it.routeId !== batch.items[i].routeId && clear(next, i, routes) ? { ...it, on: true, held: false } : it) }
}
/** What the person set by hand is no guess of an engine any more. */
export const sure = (it: Item, what: Guess): Item => it.guessed?.includes(what) ? { ...it, guessed: it.guessed.filter((g) => g !== what) } : it
/** Every change by hand goes through here. */
export const change = (batch: Batch, each: (it: Item, i: number) => Item): Batch => ({ ...batch, items: batch.items.map(each), touched: true })

/**
 * A nickname in this text that was learned for another customer was wrong: the pick takes it back.
 * True when the text names nobody without it, so the same pick can teach the right one.
 */
export function unlearn(book: AliasBook | undefined, source: string, customer: string | undefined, routes: Route[]) {
  if (!book?.ready || !customer) return false
  const text = ` ${aliasKey(source)} `, wrong = book.items.filter((x) => x.customer !== customer && text.includes(` ${aliasKey(x.alias)} `))
  wrong.forEach((x) => book.forget(x.alias))
  return wrong.length > 0 && !namesCustomer(source, routes.map((r) => ({ ...r, learnedAliases: [] })))
}
/**
 * A task picked by hand for a name the app does not know teaches that name, and picking again corrects it.
 * Returns the customer this name now stands for.
 */
export function teach(book: AliasBook | undefined, alias: string, taught?: string, customer?: string) {
  if (!book || !aliasKey(alias)) return taught
  if (taught && taught !== customer && !book.forget(alias)) taught = undefined
  if (!taught && customer && !book.remember(alias, customer)) taught = customer
  return taught
}
/**
 * A task picked by hand on one row. Untouched rows that say the same follow it, so five days of one unknown name are
 * one choice; changing a row that only followed changes that row alone. When the pick teaches the name, rows that share
 * only the name get its customer and keep their own choice.
 */
export function chooseTask(batch: Batch, i: number, id: string, routes: Route[], book?: AliasBook): Batch {
  const it = batch.items[i], route = routes.find((r) => r.id === id), source = it.aliasSource ?? ''
  const unknown = it.taught || (!it.customerName && !it.candidateIds?.length && !namesCustomer(source, routes))
  const alias = book?.ready && unknown ? aliasProposal(source) : ''
  const taught = teach(book, alias, it.taught, route?.customerName)
  const twin = (x: Item) => !!source && x.aliasSource === source && (!it.routeId || !!it.picked)
  if (taught === it.taught) return tasked(batch, (x, j) => (j === i ? withTask(x, id, { picked: !!id })
    : twin(x) && !x.picked && x.routeId === it.routeId ? withTask(x, id) : x), routes)
  const mine = routes.filter((r) => taught && r.customerName === taught)
  const known = taught && route ? [{ ...route, learnedAliases: [...(route.learnedAliases ?? []), alias] }] : []
  const comment = (x: Item) => (x.noted ? x.comment : workComment(x.aliasSource ?? '', known, undefined).trim() || DEFAULT_WORK_NOTE)
  return tasked(batch, (x, j) => {
    if (j === i) return withTask(x, id, { picked: !!id, taught, comment: comment(x) })
    if (x.picked || !x.aliasSource || aliasKey(aliasProposal(x.aliasSource)) !== aliasKey(alias)) return x
    const task = twin(x) ? route : mine.length === 1 ? mine[0] : undefined
    return withTask(x, task?.id ?? '', { customerName: taught, candidateIds: taught ? mine.map((r) => r.id) : undefined, comment: comment(x) })
  }, routes)
}
/** A new start moves the end along while the length came from the request. */
export function startAt(it: Item, from: string): Item {
  const length = Math.round(it.durationMinutes || 0), end = mins(from) + length
  const to = (it.flex || !it.to) && length > 0 && !Number.isNaN(end) ? (end < 1440 ? hhmm(end) : '') : it.to
  return sure({ ...it, from, to, defaultHours: false, suggested: false, fixed: true, noSlot: false }, 'hours')
}
export const endAt = (it: Item, to: string): Item => sure({ ...it, to, defaultHours: false, suggested: false, fixed: true, noSlot: false, flex: false }, 'hours')

const NO_TASK = 'choose task', REPORTED = 'already in HRS'
/** A click on its box. The same task, length and comment once more is no mistake when somebody ticks it. */
export const ticked = ({ it, off }: RowView, on: boolean): Item => ({ ...it, on, held: false, ...(on && off === REPORTED ? { suggested: false } : {}) })
/**
 * bad = what keeps a ticked row from being logged. asked = only its task, and the shared question above the list asks for it.
 * over = it lies over another report. twice = its own task has other hours there, which is fine because nobody named the hours of one of the two.
 */
export type RowView = { it: Item; i: number; day: Kind | 'pending'; blocked: boolean; bad: string; off: string; asked: boolean; route?: Route; over: boolean; twice: boolean }
/** Everything the panel shows and the save needs, from one place: rows, questions, what is ticked, the total and the first problem. */
export function review(batch: Batch, routes: Route[]) {
  const { items, days } = batch, groups = pickers(batch, routes)
  const by = new Map(routes.map((r) => [r.id, r] as const))
  const taskOf = (o: Item) => by.get(o.routeId)?.taskId
  const under = (it: Item, i: number) => items.filter((o, j) => j !== i && o.on && o.date === it.date && mins(o.from) < mins(it.to) && mins(it.from) < mins(o.to))
  // Only the same HRS task collides in time (two route IDs may name one task). A row whose task is unknown can be any of them.
  const own = (it: Item, i: number) => under(it, i).filter((o) => taskOf(o) === undefined || taskOf(o) === taskOf(it))
  const problem = (it: Item, i: number) => {
    const a = mins(it.from), b = mins(it.to), route = by.get(it.routeId)
    if (!route) return alreadyReported(days?.[it.date], it) ? REPORTED : NO_TASK
    if (!(a < b)) return 'set valid times'
    if (it.comment.trim().length < 3) return it.comment.trim() ? 'comment too short' : 'add a comment'
    if (longComment(it)) return 'comment too long'
    if (/HRS-PM/i.test(it.comment)) return 'remove [HRS-PM…]'
    if (alreadyReported(days?.[it.date], it, route)) return REPORTED
    const loose = may(batch, i, routes), clash = own(it, i).find((o) => !(loose || may(batch, items.indexOf(o), routes)) || (o.from === it.from && o.to === it.to))
    if (clash) return taskOf(clash) === route.taskId ? 'overlaps same task' : 'overlaps'
    const hit = hrsClash(days?.[it.date], route.taskId, it.from, it.to, loose)
    return hit === 'same' ? 'overlaps same task in HRS' : hit ? 'overlaps a report in HRS' : ''
  }
  const view = items.map((it, i): RowView => {
    const raw = days ? days[it.date] ?? 'unknown' : 'pending'
    const day: Kind | 'pending' = typeof raw === 'object' ? 'occupied' : raw
    const blocked = day !== 'free' && day !== 'occupied'
    // Hours over other hours are allowed, but they are worth a look: a meeting may already be inside a full day.
    const over = it.on && (under(it, i).length > 0 || (typeof raw === 'object' && raw.occupied.some((o) => mins(o.from) < mins(it.to) && mins(it.from) < mins(o.to))))
    const bad = it.on && !blocked ? problem(it, i) : '', twice = it.on && !blocked && !bad && (own(it, i).length > 0 || !!hrsClash(days?.[it.date], taskOf(it), it.from, it.to))
    // Why a row is not ticked: the same words as after a click on its box.
    const off = !it.on && !blocked && (it.routeId || alreadyReported(days?.[it.date], it)) ? problem(it, i) : ''
    return { it, i, day, blocked, bad, off, asked: bad === NO_TASK && groups.some((g) => shares(it, g.key)), route: by.get(it.routeId), over, twice }
  })
  const chosen = view.filter((v) => v.it.on && !v.blocked)
  const minutes = chosen.reduce((sum, v) => sum + len(v.it), 0)
  const first = chosen.find((v) => v.bad), left = chosen.length ? undefined : view.find((v) => v.off)
  const hint = !days ? 'Checking days in HRS…'
    : view.every((v) => v.blocked) ? 'Nothing here can be logged: these days are holidays, or HRS did not confirm them. Go back and try again.'
    : first?.asked ? 'Choose the task above.'
    : first ? `${niceDate(first.it.date)}: ${first.bad}` : chosen.length ? '' : left ? `${niceDate(left.it.date)}: ${left.off}` : 'Select at least one report.'
  return { groups, view, chosen, minutes, hint }
}

// A row as reviewed right now, without panel-only state. A row with valid times is
// plainly timed; only a row that still waits for times keeps its duration.
const plainRow = (it: Item): ListRow => {
  const row: ListRow = { date: it.date, from: it.from, to: it.to, comment: it.comment, routeId: it.routeId, defaultHours: it.defaultHours }
  const timed = mins(it.from) < mins(it.to)
  if (!timed && typeof it.durationMinutes === 'number') row.durationMinutes = it.durationMinutes
  if (it.customerName) row.customerName = it.customerName
  if (it.candidateIds?.length) row.candidateIds = [...it.candidateIds]
  if (it.aliasSource) row.aliasSource = it.aliasSource
  if (it.meeting) row.meeting = it.meeting
  if (it.loose) row.loose = true
  if (it.loose && it.fixed) row.fixed = true
  if (it.more) row.more = true
  if (it.guessed?.length) row.guessed = it.guessed
  if (it.moved) row.moved = it.moved
  return row
}
/** The ticked rows on days that accept reports. */
export const tickedRows = (batch: Batch) => batch.items.filter((it) => it.on && !blockedDay(batch.days?.[it.date]))
/** With the mark of the times that the app drew. */
const drawnRow = (it: Item): ListRow => it.suggested ? { ...plainRow(it), suggested: true } : plainRow(it)
/** They, or `all` rows when there is none: what a refinement works on. null until the days were checked. */
export function draftRows(batch: Batch, all = false, drawn = false): ListRow[] | null {
  if (!batch.days || batch.phase !== 'edit') return null
  const ticked = tickedRows(batch), rows = ticked.length || !all ? ticked : batch.items
  return rows.length ? rows.map(drawn ? drawnRow : plainRow) : null
}
export const loggable = (batch: Batch) => batch.items.filter((it) => !blockedDay(batch.days?.[it.date])).length
/** After a stopped save: the rows that surely did not reach HRS. Saved rows and unclear ones never come back. */
export function unsent(batch: Batch): ListRow[] {
  if (batch.phase !== 'done') return []
  return batch.items.filter((_, i) => batch.stat[i] === 'not saved' || batch.stat[i] === 'not sent').map(drawnRow)
}
/** What "Continue" works on. */
export function restOf(batch: Batch): Batch {
  const own = new Set(batch.items.filter((_, i) => batch.stat[i]?.startsWith('saved')).map((it) => it.date))
  return { ...newBatch(unsent(batch), batch.kind), touched: true,
    was: Object.fromEntries(Object.entries(batch.days ?? {}).filter(([date]) => !own.has(date))) }
}
export const savedCount = (batch: Batch) => Object.values(batch.stat).filter((s) => s === 'saved' || s === 'saved, warning').length
