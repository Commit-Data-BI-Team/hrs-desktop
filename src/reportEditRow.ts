import { assertComments, assertDurationChanges, assertValidDay, durationOnly, resizeReport } from './dayIntegrity'
import { leaveTask } from './smartAbsence'
import { SIGN_IN_AGAIN } from './hrsErrors'
import { failed } from './plainWords'
import type { ExactEdit } from './reportEditDraft'
import { niceDate } from './smartBatch'
import { better, bySix, CLOSE, inTheWay, OPEN, type Span } from './smartSlots'

// Pure rules of the edit form: which tasks can be chosen, what is sent to HRS for
// the changed row, what is still missing and what will happen in Jira.
export type ReportRow = {
  taskId: number; taskName: string; projectInstance: string; hours_HHMM: string
  comment: string; reporting_from: string; from?: string; to?: string
}
export type EditTask = {
  taskId: number; taskName: string; customerName: string; projectName: string
  projectInstance?: string; isActiveTask?: boolean; date?: string
}
export type EditMission = {
  id: string; name: string; customerName: string; projectName?: string | null
  hrsTaskIds?: string[]; virtual: boolean; shared?: boolean; jiraIssueKey?: string | null
}
/** overlap: nobody named these hours, and they lie over another report of the same task. */
export type RowChange = { comment: string; hours?: string; from?: string; task?: EditTask; overlap?: boolean }

export const HOURS_ONLY = 'HRS keeps only the hours of this report, so its task cannot be changed here.'

// HRS takes the whole day at once: the changed row stays in its place and every other row is passed on untouched.
export function editedDay<T extends ReportRow>(rows: T[], changes: Map<number, RowChange>): T[] {
  return rows.map((row, index) => {
    const change = changes.get(index)
    if (!change) return row
    const { task, comment, from = row.from, hours = row.hours_HHMM } = change
    if (!task || task.taskId === row.taskId) return resizeReport({ ...row, from }, hours, comment)
    if (durationOnly(row)) throw Error(HOURS_ONLY)
    // Only what belongs to the report itself moves along. The project instance is the one of the new task,
    // as in a new report, and nothing HRS said about the old task (such as its reporting mode) is kept.
    const moved = {
      taskId: task.taskId, taskName: task.taskName, projectInstance: task.projectInstance || task.projectName || '',
      hours_HHMM: row.hours_HHMM, comment: row.comment, reporting_from: row.reporting_from, from, to: row.to
    }
    return resizeReport(moved as T, hours, shownComment(comment))
  })
}

// Older reports carry their shared task as a marker inside the comment. It is not text for people:
// the form hides it, an edit keeps it, and only a change of task drops it.
const MARKER = /\s*\[HRS-PM:[^\]]+\]\s*/gi
export function shownComment(raw: string) {
  return raw.search(MARKER) < 0 ? raw : raw.replace(MARKER, ' ').trim()
}
export function savedComment(raw: string, text: string, moved: boolean) {
  const marker = moved ? '' : raw.match(MARKER)?.[0].trim() ?? ''
  if (text.trim() === shownComment(raw).trim()) return moved ? shownComment(raw) : raw
  return [text.trim(), marker].filter(Boolean).join(' ')
}

// The customer and project a report counts for, by the same rules as a new report.
export function countsFor(task?: EditTask | null, mission?: EditMission | null, instance = '') {
  const customer = mission?.customerName?.trim() || task?.customerName || ''
  const project = mission?.projectName?.trim() || (mission?.shared ? customer : '') ||
    task?.projectName?.trim() || task?.projectInstance?.trim() || instance || customer
  return { customer, project }
}

export type EditOption = {
  value: string; taskId: number; missionId: string | null; shared: boolean
  customer: string; project: string; task: string; label: string
  // Every name the customer is known by: in HRS, its display name and learned nicknames.
  customerNames: string[]
  // The HRS task that is written to the day.
  hrs: EditTask
}
type OptionSource = {
  tasks: EditTask[]; missions: EditMission[]; hidden?: string[]; favorites?: string[]
  shownName?: (customer: string) => string; nicknames?: { alias: string; customer: string }[]
  row: ReportRow; mission: EditMission | null
}

function newer(a: EditTask, b: EditTask) {
  const at = (task: EditTask) => task.date ? Date.parse(task.date) : NaN
  if (!Number.isNaN(at(a))) return Number.isNaN(at(b)) || at(a) > at(b)
  return Number.isNaN(at(b)) && a.taskId > b.taskId
}

// The choices of the manual form in one list: active tasks of visible projects, a shared task instead of
// the HRS task behind it. The report's present task is always in the list, also when it is no longer active.
export function editOptions({ tasks, missions, hidden = [], favorites = [], shownName = name => name,
  nicknames = [], row, mission }: OptionSource): { options: EditOption[]; current: EditOption } {
  const option = (task: EditTask, linked: EditMission | null, instance = ''): EditOption => {
    const { customer: raw, project } = countsFor(task, linked, instance)
    const customer = raw && (shownName(raw) || raw)
    const name = linked ? linked.name + (linked.shared ? ' · Shared' : '') : task.taskName
    return {
      value: linked ? 'pm-mission:' + linked.id : 'hrs:' + task.taskId, taskId: task.taskId,
      missionId: linked?.id ?? null, shared: !!linked?.shared, customer, project, task: name,
      label: [customer, project !== raw && project, name].filter(Boolean).join(' · '),
      customerNames: [...new Set([raw, customer, ...nicknames.filter(n => n.customer === raw).map(n => n.alias)])].filter(Boolean),
      hrs: task
    }
  }
  const byId = new Map<number, EditTask>()
  for (const task of tasks) if (Number.isSafeInteger(task.taskId) && task.taskId > 0 && !byId.has(task.taskId)) byId.set(task.taskId, task)
  const scopes = new Map<string, EditTask[]>()
  for (const task of byId.values()) {
    if (!task.taskName || hidden.includes(task.projectName)) continue
    const key = JSON.stringify([task.customerName, task.projectName])
    scopes.set(key, [...(scopes.get(key) ?? []), task])
  }
  const found: EditOption[] = []
  for (const all of scopes.values()) {
    const active = all.filter(task => task.isActiveTask !== false)
    const pool = active.length ? active : all
    const linked = missions.flatMap(m => {
      const base = m.virtual && m.customerName === pool[0].customerName &&
        pool.find(task => String(task.taskId) === String(m.hrsTaskIds?.[0]))
      return base ? [option(base, m)] : []
    })
    const behind = new Set(linked.map(o => o.taskId))
    const named = new Map<string, EditTask>()
    for (const task of pool) {
      const other = named.get(task.taskName)
      if (!other || newer(task, other)) named.set(task.taskName, task)
    }
    found.push(...linked, ...[...named.values()].filter(task => !behind.has(task.taskId)).map(task => option(task, null)))
  }
  const now = option(byId.get(row.taskId) ?? { taskId: row.taskId, taskName: row.taskName, customerName: '', projectName: '' },
    mission?.virtual ? mission : null, row.projectInstance)
  const current = found.find(o => o.value === now.value) ?? now
  // The synced copy keeps a shared task on a row whose HRS task did not change, so leaving it for
  // the bare HRS task would not take effect. Such a choice is not offered.
  const options = [...new Map([current, ...found].map(o => [o.value, o])).values()].filter(o =>
    o === current || !current.shared || o.shared || o.taskId !== current.taskId)
  const liked = new Set(options.filter(o => favorites.includes(o.project)).map(o => o.customer))
  const rank = (o: EditOption) => [liked.has(o.customer) ? 0 : 1, o.customer, favorites.includes(o.project) ? 0 : 1,
    o.project, o.missionId ? 0 : 1, o.task] as const
  options.sort((a, b) => {
    const left = rank(a), right = rank(b)
    for (let i = 0; i < left.length; i++) {
      const order = String(left[i]).localeCompare(String(right[i]))
      if (order) return order
    }
    return 0
  })
  return { options, current }
}

const plain = (value: string) => value.normalize('NFKC').toLowerCase()
export function searchOptions(options: EditOption[], text: string) {
  const words = plain(text).replace(/[\u2066-\u2069]/gu, '').split(/[\s·]+/u).filter(Boolean)
  return options.filter(o => {
    const names = plain([...o.customerNames, o.project, o.task].join(' '))
    return words.every(word => names.includes(word))
  })
}

export type EditForm = { option: string; from: string; to: string; hours: string; comment: string }
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const minutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
const clock = (total: number) => String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')

/** HRS writes the midnight at which a report ends as 00:00. */
export function lengthOf(from: string, to: string) {
  if (!TIME.test(from) || !TIME.test(to)) return null
  const length = (minutes(to) || 1440) - minutes(from)
  return length > 0 && length < 1440 ? clock(length) : null
}
/** A length for people: 4:30 and not 04:30, which is a time of day. */
export const shortLength = (length: string) => length.replace(/^0(?=\d:)/, '')
export function hoursText(value: string) {
  const text = value.trim().replace(',', '.')
  const parts = /^(\d{1,2}):([0-5]\d)$/.exec(text)
  const total = parts ? Number(parts[1]) * 60 + Number(parts[2]) : /^\d+(?:\.\d+)?$/.test(text) ? Math.round(Number(text) * 60) : 0
  return total > 0 && total <= 1440 ? clock(total) : null
}
export function formOf(row: ReportRow, option: string): EditForm {
  return { option, from: row.from ?? '', to: row.to ?? '', hours: row.hours_HHMM, comment: shownComment(row.comment || '') }
}

/** One that ends after six, or at midnight, which HRS writes as 00:00. */
const evening = (to: string) => (minutes(to) || 1440) > CLOSE
/** The fields with the exact values of a request. An end that is not on the same day stays empty. */
export function exactForm(row: ReportRow, { from, to, minutes: length, comment }: ExactEdit): Omit<EditForm, 'option'> {
  const now = { ...formOf(row, ''), ...(comment ? { comment } : {}) }, start = from || (length && TIME.test(to) && minutes(to) >= length ? clock(minutes(to) - length) : now.from)
  if (durationOnly(row)) return { ...now, hours: (length ? clock(length) : lengthOf(from, to)) ?? now.hours }
  const end = length && TIME.test(start) ? minutes(start) + length : 0
  // A length alone names no hour, so it ends at six and begins earlier.
  const back = !from && !to && end > CLOSE && !evening(now.to) ? bySix(length) : null
  return { ...now, from: start, to: to || (end ? end < 1440 ? clock(end) : end > 1440 ? '' : now.to === '00:00' ? now.to : '23:59' : now.to), ...back }
}
/**
 * What a change in words made of these times. named: the words say the hours. Otherwise a report that would go on after six ends there and
 * begins earlier, unless it was in the evening before. chosen: the app chose them, so they may lie over another report of the same task.
 */
export function retimed(was: { from: string; to: string }, now: { from: string; to: string }, named: boolean): { from: string; to: string; chosen: boolean } {
  const { from, to } = now, chosen = !named && !!lengthOf(from, to) && (from !== was.from || to !== was.to)
  const back = chosen && evening(to) && !evening(was.to) ? bySix((minutes(to) || 1440) - minutes(from)) : null
  return { from, to, ...back, chosen }
}
/** The other reports of this day. */
const beside = (rows: ReportRow[], index: number) => rows.flatMap((row, i): Span[] => i !== index && row.from && row.to ? [[minutes(row.from), minutes(row.to) || 1440, row.taskId]] : [])
/** Hours that the app chose leave the other reports of this HRS task alone as long as the day has a place for that. The nearest one is taken. */
export function apart<T extends { from: string; to: string }>(times: T, rows: ReportRow[], index: number, taskId: number): T {
  const from = minutes(times.from), to = minutes(times.to) || 1440, start = from >= OPEN && to <= CLOSE ? better([from, to, taskId], beside(rows, index), true) : undefined
  return start === undefined ? times : { ...times, from: clock(start), to: clock(start + to - from) }
}
const oneLine = (comment: string) => shownComment(comment).replace(/\s+/g, ' ').trim()
/** Where a report stands that was read before: in its old place, or wherever one looks like it when the day has changed since. */
export function sameReports(rows: ReportRow[], was: ExactEdit['was']): number[] {
  const same = (row: ReportRow) => row.taskId === was.taskId && hoursText(row.hours_HHMM) === clock(was.minutes) && oneLine(row.comment || '') === oneLine(was.comment)
  return rows.length === was.of && same(rows[was.at]) ? [was.at] : rows.flatMap((row, i) => same(row) ? [i] : [])
}

export type EditField = keyof EditForm
export type EditCheck = { change: RowChange | null; problem: string; field: EditField | '' }
// The very checks that guard the save run here too, so Save is only offered for a day HRS can take.
// chosen: nobody named the times of the form. They may lie over a report of the same task when the day has no other place.
export function checkEdit(date: string, rows: ReportRow[], index: number, form: EditForm, task: EditTask | null, chosen = false): EditCheck {
  const row = rows[index]
  const first = formOf(row, form.option)
  const only = durationOnly(row)
  const stop = (problem: string, field: EditField | '' = ''): EditCheck => ({ change: null, problem, field })
  const changed = !!task || form.comment.trim() !== first.comment.trim() ||
    (only ? hoursText(form.hours) !== hoursText(first.hours) : form.from !== first.from || form.to !== first.to)
  if (!changed) return stop('Nothing changed yet.')
  if (only && task) return stop(HOURS_ONLY, 'option')
  if (!only && !TIME.test(form.from)) return stop('Enter a start time.', 'from')
  if (!only && !TIME.test(form.to)) return stop('Enter an end time.', 'to')
  const hours = only ? hoursText(form.hours) : lengthOf(form.from, form.to)
  if (!hours) return only ? stop(HOW_HOURS, 'hours')
    : stop('End must be after start on the same day.', 'to')
  if (form.comment.trim().length < 3) return stop('Add a short, informative comment.', 'comment')
  const change: RowChange = {
    hours, comment: savedComment(row.comment || '', form.comment, !!task),
    ...(only ? {} : { from: form.from }), ...(task ? { task } : {})
  }
  try { assertComments([{ ...row, comment: change.comment }], rows) } catch (error) { return stop((error as Error).message, 'comment') }
  const others = rows.filter((_, i) => i !== index)
  try {
    const after = editedDay(rows, new Map([[index, change]]))
    try { assertValidDay(after, rows) } catch (error) {
      if (!chosen || inTheWay([minutes(form.from), minutes(form.to) || 1440, task?.taskId ?? row.taskId], beside(rows, index))) throw error
      assertValidDay(after, rows, true)
      change.overlap = true
    }
    assertDurationChanges(rows, after)
  } catch (error) {
    const taskId = task?.taskId ?? row.taskId
    const clash = !only && others.find(r => r.taskId === taskId && r.from && r.to && minutes(form.from) < (minutes(r.to) || 1440) && minutes(r.from) < (minutes(form.to) || 1440))
    return clash ? stop(`This time overlaps another report of the same HRS task (${clash.from}–${clash.to}).`, 'from')
      : stop(error instanceof Error ? error.message : String(error))
  }
  if (secondAbsence(others, task, row)) return stop(absenceProblem(date), 'option')
  return { change, problem: '', field: '' }
}

export const HOW_HOURS = 'Enter the hours as 1:30 or 1.5.'
const ABSENCE = ' already has an absence. Review that entry in HRS instead of adding a second one.'
export function secondAbsence(others: ReportRow[], task: EditTask | null | undefined, old: ReportRow) {
  return !!task && !!leaveTask(task.taskName) && !leaveTask(old.taskName) && others.some(row => leaveTask(row.taskName || ''))
}
export const absenceProblem = (date: string) => niceDate(date) + ABSENCE

// What will change, in the fewest words: the first name that differs, the times, and that the comment is new.
export function editSummary(row: ReportRow, form: EditForm, was: EditOption, now: EditOption) {
  const first = formOf(row, was.value)
  const parts: { was: string; now: string }[] = []
  if (was.value !== now.value) {
    const level = (['customer', 'project', 'task'] as const).find(key => was[key] !== now[key]) ?? 'task'
    parts.push({ was: was[level] || was.project || was.task, now: now[level] || now.project || now.task })
  }
  if (durationOnly(row)) {
    if (hoursText(form.hours) !== hoursText(first.hours)) parts.push({ was: shortLength(first.hours), now: shortLength(hoursText(form.hours) ?? '') })
  } else if (form.from !== first.from || form.to !== first.to) {
    parts.push({ was: first.from + '–' + first.to, now: form.from + '–' + form.to })
  }
  return { parts, comment: form.comment.trim() !== first.comment.trim() }
}

// An error in plain words: without Electron's prefix and without our own codes.
export function plainProblem(error: unknown) {
  const text = (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method '[^']*':\s*(?:Error:\s*)?/, '').replace(/^[A-Z]+(?:_[A-Z]+)+:\s*/, '').trim()
  const words = text === 'AUTH_REQUIRED' ? `${SIGN_IN_AGAIN} Nothing was saved.`
    : text.startsWith('HRS rejected the save') ? text + ' Nothing was saved.' : text
  return /[.!?]$/.test(words) ? words : words + '.'
}

export const REPORT_SAVED = 'Report saved.'
/** Why a save did not happen. That nothing was saved stands in front, unless the reason says it itself. */
export function saveProblem(what: 'report' | 'change', error: unknown) {
  const why = plainProblem(error)
  return /nothing was s(?:aved|ent)|not saved/i.test(why) ? why : failed(`The ${what} was not saved.`, why)
}

/** HRS gave no clear answer: the hours can be there although nothing confirmed them. */
export const isUnconfirmed = (error: unknown) => String(error).includes('HRS_PENDING_VERIFICATION')
export const unconfirmedText = (what: 'change' | 'report', date: string) =>
  `HRS did not answer, so it is not clear yet whether this ${what} of ${niceDate(date)} was saved. This is checked by itself.`

/** Issues where a worklog can remain, because only the user can tell whose it is. */
export const leftInJira = (issues: string[] = []) =>
  issues.length ? ` A worklog on ${[...new Set(issues)].join(', ')} may still be in Jira. Look there yourself.` : ''
export const DAY_CHANGED_SINCE = 'This day has changed since the deletion. Look at it on Log: if the report is still there, delete it again.'

export const JIRA_NEEDED = 'Connect Jira and choose a work item before logging this task.'
type JiraSide = { mission: Pick<EditMission, 'virtual' | 'jiraIssueKey'> | null; customer: string }
// The issue a worklog belongs to after the edit. A shared task always logs to its own issue. Another task of
// the same customer keeps the linked issue, another customer takes the issue mapped to it. A report without
// a linked worklog stays out of Jira unless its new task is a shared one.
export function issueAfter(linked: string | null, was: JiraSide, now: JiraSide, mapped: string | null) {
  if (now.mission?.virtual) return now.mission.jiraIssueKey?.trim() || null
  if (!linked) return null
  return !was.mission?.virtual && was.customer === now.customer ? linked : mapped
}
