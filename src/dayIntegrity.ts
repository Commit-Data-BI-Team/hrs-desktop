// Shared by the tray and Electron main. An HRS write replaces the entire day.
// Never infer a missing time slot from a gap or from the task id alone.
export type DayRow = {
  taskId: number; hours_HHMM: string; comment?: string; reporting_from?: string
  projectInstance?: string; from?: string; to?: string
  reporting_mode?: string
}
type Timed = { from: string; to: string }
/** overlap: nobody named the hours of what is new on this day, so on a full day they may lie over a report of the same task. */
export type DayGuard = { before: (DayRow & Timed)[]; session: string; overlap?: boolean }
export const DAY_CHANGED = 'HRS_DAY_CHANGED: This day changed in HRS. Look at it again and repeat the step.'
export const DAY_OTHER = 'HRS_DIFFERENT: This day was not saved as you sent it. HRS has other hours for it now, so look at them first.'
const BAD_TIME = 'HRS did not send the times of this report. Open the day again.'

function minutes(s?: string, duration = false) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(s || '')
  if (!m || (!duration && Number(m[1]) >= 24)) throw Error(BAD_TIME)
  return Number(m[1]) * 60 + Number(m[2])
}
function clock(m: number) {
  if (m < 0 || m >= 1440) throw Error('The report must start and end on the same day.')
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
}
function time(value: unknown) {
  const m = typeof value === 'string' && /(?:^|[ T])(\d{1,2}:[0-5]\d)(?::\d{2})?/.exec(value.trim())
  return m ? clock(minutes(m[1])) : undefined
}
function endpoints(r: Record<string, unknown>) {
  return [r.from ?? r.start ?? r.start_time ?? r.from_time ?? r.time_from ?? r.timeFrom,
    r.to ?? r.end ?? r.end_time ?? r.to_time ?? r.timeTo]
}
function range(r: Record<string, unknown>) {
  const [start,end] = endpoints(r)
  const from = time(start), to = time(end)
  return from && to ? {from, to} : null
}
function parsedDetail(input: unknown) {
  if (!input || typeof input !== 'object') return null
  const d = input as Record<string, unknown>
  const span = range(d)
  if (!span) return null
  return {
    ...span, taskId: Number(d.taskId),
    note: d.comment ?? d.task_comment ?? d.taskComment ?? d.description ?? d.note,
    location: d.reporting_from ?? d.reportingFrom,
    duration: d.hours_HHMM ?? d.hoursHHMM
  }
}
// /api/user_work_logs/ returns task envelopes. Their reports[] hold the
// individual slots; "id" inside a slot is NOT the HRS task id. Older HRS
// responses supplied flat details. Keep the parent identity for every slot.
function reportDetails(details: unknown[]) {
  return details.flatMap((value): Record<string,unknown>[] => {
    if (!value || typeof value !== 'object') return []
    const parent = value as Record<string,unknown>
    if (!Array.isArray(parent.reports) || !parent.reports.length) return [parent]
    const id = Number(parent.taskId)
    if (!Number.isSafeInteger(id) || id <= 0) throw Error(BAD_TIME)
    return parent.reports.map(value => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(BAD_TIME)
      const slot = value as Record<string,unknown>
      if (slot.taskId != null && Number(slot.taskId) !== id) throw Error(BAD_TIME)
      return {...slot,taskId:id,reporting_mode:parent.reporting_mode ?? slot.reporting_mode}
    })
  })
}
function validRange(r: DayRow, span: Timed) {
  const duration = minutes(r.hours_HHMM, true)
  return duration > 0 && end(span.to) - minutes(span.from) === duration
}
// A report until midnight ends at 00:00. The forms of the app do not make one, but a day in HRS can hold it.
const end = (to?: string) => minutes(to) || 1440
// Empty strings on BOTH sides are the internal representation of a duration, never midnight.
// Permission to retain such a row is checked again against fresh HRS data by the main process.
export function durationOnly(row: DayRow) {
  return row.from === '' && row.to === ''
}
export function needsDayDetails(row: DayRow) {
  return !row.from || !row.to || (row.from === row.to && time(row.from) === '00:00')
}
// Everything HRS shows about a row before its times are known. Two rows with one
// identity are interchangeable; any difference between them keeps them apart.
function identity(r: DayRow) {
  return JSON.stringify([r.taskId, r.hours_HHMM, r.comment || '', r.reporting_from || '',
    r.projectInstance || '', r.reporting_mode || '', r.from || '', r.to || ''])
}
const places = (all: unknown[]) => JSON.stringify(all.map(place => place || '').sort())
export function resolveDayRows<T extends DayRow>(reports: T[], details: unknown[], readBack = false): (T & Timed)[] {
  const ranges = reports.map(r => range(r))
  const flat = reportDetails(details)
  const candidates = flat.map(parsedDetail)
  // A slot is identified by its HRS task and its times, never by the clock alone. HRS can hold one twice: each is used once.
  const taken = new Set<unknown>()
  ranges.forEach((s, i) => {
    const held = s ? candidates.filter(d => d && !taken.has(d) && d.taskId === reports[i].taskId && d.from === s.from && d.to === s.to) : []
    if (held.length) taken.add(held.find(d => d?.note === (reports[i].comment ?? '')) ?? held[0])
  })
  return reports.map((row, i) => {
    let span = ranges[i]
    const own = flat.filter(d => Number(d.taskId) === row.taskId)
    const modes = [row, ...own].map(d => d.reporting_mode).filter(Boolean)
    const hourly = modes.length > 0 && modes.every(mode => mode === 'HOURLY')
    const blank = (d: Record<string,unknown>) => endpoints(d).every(v => v == null || v === '') ||
      (hourly && endpoints(d).every(v => v === '00:00' || v === '00:00:00'))
    // The detail endpoint can be a task catalogue, not a list of intervals.
    // Missing mode is allowed only as evidence of a new write, never to replace a prior day.
    // A populated detail list containing only other tasks is conflicting
    // evidence, not evidence that this task is duration-only.
    const unlabelled = readBack && !modes.length && (!details.length || own.length > 0)
    if ((hourly || unlabelled) && blank(row) && own.every(blank)) {
      if (!minutes(row.hours_HHMM, true) || minutes(row.hours_HHMM, true) > 1440) throw Error(BAD_TIME)
      return { ...row, from: '', to: '' }
    }
    if (!span) {
      const matches = candidates.filter(d => d && d.taskId === row.taskId &&
        !taken.has(d) && validRange(row, d) &&
        (!d.duration || minutes(String(d.duration), true) === minutes(row.hours_HHMM, true)) &&
        (d.note == null || String(d.note) === (row.comment ?? '')) &&
        (!row.from || time(row.from) === d.from) && (!row.to || time(row.to) === d.to))
      // Identical reports (same task, duration and note at 09-11 and 14-16) are
      // confirmed only by exactly as many slots, equal ones when HRS holds the same
      // report twice. Which row takes which slot changes nothing, so they are paired in time order.
      const twins = reports.flatMap((r, j) => !ranges[j] && identity(r) === identity(row) ? [j] : [])
      // A report without a place of work fits every slot. Reports that differ in nothing else are told apart by the
      // place, but only when the slots name exactly the places of these reports, not one more and not one less.
      const alike = reports.filter((r, j) => !ranges[j] && identity({ ...r, reporting_from: '' }) === identity({ ...row, reporting_from: '' }))
      const named = places(alike.map(r => r.reporting_from)) === places(matches.map(d => d?.location))
      const slots = matches.flatMap(d => d && (named ? (d.location || '') === (row.reporting_from || '')
        : !d.location || !row.reporting_from || d.location === row.reporting_from) ? [d] : [])
        .sort((a, b) => minutes(a.from) - minutes(b.from))
      if (slots.length !== twins.length) throw Error(BAD_TIME)
      twins.forEach((j, n) => { ranges[j] = { from: slots[n].from, to: slots[n].to }; taken.add(slots[n]) })
      span = ranges[i]
    }
    if (!span) throw Error(BAD_TIME)
    if (!validRange(row, span)) throw Error(BAD_TIME)
    return { ...row, ...span }
  })
}
/** The rows with their times, to look at and to compare. A task whose times HRS does not say clearly stays without them. */
export function withTimes<T extends DayRow>(rows: T[], details: unknown[]): T[] {
  return rows.map(row => {
    const own = rows.filter(r => r.taskId === row.taskId)
    try {
      return resolveDayRows(own, details.filter(d => Number((d as DayRow | null)?.taskId) === row.taskId))[own.indexOf(row)]
    } catch { return { ...row, from: '', to: '' } }
  })
}
// before: the day as HRS holds it. What overlaps there already can only be repaired when the day may be written,
// so only a report whose task or times are not in it is refused.
export function assertValidDay(rows: DayRow[], before: DayRow[] = [], overlap = false) {
  const held = before.map(row => ({ row, key: slotKey(row) }))
  const slots = rows.flatMap(row => {
    if (!Number.isSafeInteger(row.taskId) || row.taskId < 1) throw Error(BAD_TIME)
    if (durationOnly(row)) {
      const duration = minutes(row.hours_HHMM, true)
      if (!duration || duration > 1440 || row.reporting_mode === 'FROM_TO') throw Error(BAD_TIME)
      return []
    }
    if (!row.from || !row.to ||
        !validRange(row, {from: row.from, to: row.to})) throw Error(BAD_TIME)
    const key = slotKey(row), i = held.findIndex(old => old.key === key)
    if (i >= 0) held.splice(i, 1)
    return [{ taskId: row.taskId, from: minutes(row.from), to: end(row.to), added: i < 0 }]
  })
  type Slot = typeof slots[number]
  // A report that only became shorter takes no time that it did not have.
  const shorter = (a: Slot) => held.some(({ row }) => row.taskId === a.taskId && !durationOnly(row) && minutes(row.from) <= a.from && a.to <= end(row.to))
  // Different HRS tasks may share or overlap a range. Only the same task
  // collides, and an exact duplicate is the plainest same-task overlap.
  if (slots.some(a => a.added && slots.some(b => b !== a && a.taskId === b.taskId && a.from < b.to && b.from < a.to &&
    ((a.from === b.from && a.to === b.to) || !(overlap || shorter(a))))))
    throw Error('This time overlaps another report.')
}
// HRS lets people write more on its website. A day is sent back whole, so what stands there goes back as it is.
const COMMENT_LIMIT = 2000
export const longComment = (row: { comment?: string }) => (row.comment || '').length > COMMENT_LIMIT
/** Beside the name of a comment field, when the comment is longer than HRS takes. Nothing is ever cut off without a word. */
export const commentLength = (comment: string) => longComment({ comment }) ? ` · ${comment.length.toLocaleString('en-US')} of 2,000 characters` : ''
export function assertComments(rows: DayRow[], before: DayRow[]) {
  if (rows.some(row => longComment(row) && !before.some(old => old.comment === row.comment)))
    throw Error('Shorten the comment to 2,000 characters.')
}
const slotKey = (r: DayRow) => durationOnly(r) ? '' : [r.taskId, minutes(r.from), minutes(r.to)].join('|')
export function durationKey(r: DayRow) {
  return JSON.stringify([r.taskId, minutes(r.hours_HHMM, true), r.comment || '', r.reporting_from || ''])
}
function key(r: DayRow) {
  return JSON.stringify([durationKey(r), ...(durationOnly(r) ? [] : [minutes(r.from), minutes(r.to)])])
}
export function sameTimedDay(a: DayRow[], b: DayRow[]) {
  return a.length === b.length && JSON.stringify(a.map(key).sort()) === JSON.stringify(b.map(key).sort())
}

// HRS keeps some tasks with their hours only. It shows them without times or from midnight on, and any save of the day
// can turn one into the other, so these times say nothing.
export const hoursOnly = (r: DayRow) => durationOnly(r) || (minutes(r.from) === 0 && end(r.to) === minutes(r.hours_HHMM, true))
const told = (r: DayRow) => JSON.stringify([r.taskId, minutes(r.hours_HHMM, true), (r.comment || '').replace(/\s+/g, ' ').trim(), r.reporting_from || ''])
/** The same reports, however HRS writes blanks and the times of a task that has only hours. */
export function sameDay(a: DayRow[], b: DayRow[]) {
  const rest = b.slice(), at = (r: DayRow) => hoursOnly(r) ? '' : minutes(r.from) + '|' + minutes(r.to)
  const take = (fits: (other: DayRow) => boolean) => {
    const i = rest.findIndex(fits)
    if (i >= 0) rest.splice(i, 1)
    return i >= 0
  }
  // Equal rows find each other first, then those with real times, and last the ones that fit any time.
  return a.length === b.length && a.filter(row => !take(other => key(other) === key(row)))
    .sort((x, y) => Number(hoursOnly(x)) - Number(hoursOnly(y)))
    .every(row => take(other => told(other) === told(row) && (!at(row) || !at(other) || at(row) === at(other))))
}
function hoursByTask(rows: DayRow[]) {
  const sums: Record<string, number> = {}
  for (const row of rows) sums[row.taskId] = (sums[row.taskId] ?? 0) + minutes(row.hours_HHMM, true)
  return JSON.stringify(Object.entries(sums).sort())
}
/** What became of a save, by what HRS holds after it. HRS replaces the whole day, so it did all of it or nothing. The day is
    saved when its hours stand on their tasks: times and comments HRS may write in its own way. */
export function afterSave(before: DayRow[], sent: DayRow[], now: DayRow[]): 'saved' | 'as before' | 'other' {
  if (sameTimedDay(sent, now)) return 'saved'
  if (sameTimedDay(before, now)) return 'as before'
  return sameDay(sent, now) ? 'saved' : sameDay(before, now) ? 'as before' : hoursByTask(sent) === hoursByTask(now) ? 'saved' : 'other'
}

export function assertDurationChanges(before: DayRow[], after: DayRow[]) {
  const retained = before.filter(hoursOnly)
  const held = before.map(durationKey)
  const used = new Set<string>()
  for (const row of after) {
    if (durationOnly(row)) {
      const i = retained.findIndex(r => r.taskId === row.taskId)
      if (i < 0) throw Error(BAD_TIME)
      retained.splice(i, 1)
    }
    if (after.some(r => r.taskId === row.taskId && durationOnly(r))) {
      const id = durationKey(row), i = held.indexOf(id)
      if (i >= 0) held.splice(i, 1)
      else if (used.has(id)) throw Error('This duration is already reported for the same task. Review the day in HRS.')
      used.add(id)
    }
  }
}
export function resizeReport<T extends DayRow>(row: T, hours: string, comment: string) {
  const duration = minutes(hours, true)
  if (!duration) throw Error('Enter a positive duration.')
  if (durationOnly(row)) return { ...row, hours_HHMM: hours, comment }
  const end = minutes(row.from) + duration
  // Midnight is an end in HRS, anything after it is another day.
  return { ...row, hours_HHMM: hours, comment, to: end === 1440 ? '00:00' : clock(end) }
}
export function sameSelection(shown: DayRow[], fresh: DayRow[]) {
  return shown.length === fresh.length && shown.every((row, i) => {
    const slot = range(row)
    const other = fresh[i]
    return Number(row.taskId) === Number(other.taskId) && row.hours_HHMM === other.hours_HHMM &&
      (row.comment || '') === (other.comment || '') && (row.reporting_from || '') === (other.reporting_from || '') &&
      (row.projectInstance || '') === (other.projectInstance || '') &&
      (!slot || (durationOnly(other) && needsDayDetails(row)) || (slot.from === other.from && slot.to === other.to))
  })
}
const sum = (all: number[]) => all.reduce((total, n) => total + n, 0)
/**
 * The day holds more or less than a running list expects. Only the number of reports and their total count: the list was
 * reviewed with an answer about the whole month, the save reads the day alone, and other blanks or another order are no change.
 */
export const changedSince = (due: number[] | undefined, now: number[]) =>
  !!due && (due.length !== now.length || sum(due) !== sum(now))
