import { FULL_DAY } from './capForecast'
import { clock } from './clock'
import { monthGoals, workDays, type Commitment, type Goal } from './commitments'
import { hasGoalCalendar, summarize, type InsightMonth, type InsightRow, type Summary } from './personalInsights'
import { aggregateSharedProjects, getSharedProjectKey, type SharedProjectSourceEntry, type SharedProjectSummary } from './sharedProjects'

// What My month says about the months of one reporter: which stretches are compared, the six bars, the wording,
// the lists inside a row and the suggestions. Pure like personalInsights.ts: the caller supplies "today".

export type MonthState = { state: 'ready'; data: InsightMonth } | { state: 'error' }
/**
 * How much of a month a slice covers. matched: its first N workdays, as many as the open month has had so far.
 * short: all of a month with fewer workdays than that. to-date: the open month through today. ahead: not started.
 */
export type Basis = 'full' | 'to-date' | 'matched' | 'short' | 'ahead'
/** One month summarised over one stretch; `rows` are exactly the rows the summary covers. */
export type Slice = { summary: Summary; rows: InsightRow[]; through: string; workdays: number; basis: Basis }
export type MonthView = {
  month: string
  status: 'loading' | 'error' | 'ready'
  data: InsightMonth | null
  /** The month's workdays. */
  dates: string[]
  /** The whole month, or the open month through today. */
  whole: Slice | null
  /** The stretch comparable with the selected month; null when there is none. */
  like: Slice | null
}
export type Model = {
  /** Oldest first; the last one is the selected month. */
  views: MonthView[]
  when: 'past' | 'open' | 'ahead'
  /** Workdays of the open month through today. */
  elapsed: number
  matched: boolean
}
export type Compared = { tone: 'less' | 'more' | 'same' | 'new'; short: string; text: string }
export type ProjectReport = { date: string; from: string; to: string; task: string; comment: string; minutes: number }
export type ProjectLine = {
  key: string
  customer: string
  project: string
  minutes: number
  tasks: { task: string; minutes: number }[]
  /** Newest first. */
  reports: ProjectReport[]
  /** Minutes in the comparable stretch of the month before; null without one. */
  before: number | null
}
/** `text` may stand next to a user's own names; `fact` never contains any of them. */
export type Tip = { id: string; score: number; subject?: { customer: string; project: string }; text: string; fact: string }

/** Facts for the local model are fixed English templates with computed numbers only. */
export const FACT_RE = /^[A-Za-z0-9 .,]{1,155}$/
export const VISIBLE_TIPS = 3
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const monthLong = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month
export const monthShort = (month: string) => monthLong(month).slice(0, 3)
export const monthTitle = (month: string) => `${monthLong(month)} ${month.slice(0, 4)}`
export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`
export const decimal = (value: number) => String(Math.round(value * 10) / 10)
export const weekdayName = (index: number | null) => (index === null ? '' : WEEKDAYS[index] ?? '')
const share = (part: number, total: number) => (total > 0 ? Math.round((part * 100) / total) : null)
const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const dayOf = (row: { date: string }) => row.date.slice(0, 10)


/** For the narrow label of a bar: whole hours, and the exact time where a rounded hour would say too little. */
export function hoursShort(minutes: number) {
  const whole = Math.round(minutes)
  return whole === 0 ? '0' : whole < 600 ? clock(minutes) : String(Math.round(minutes / 60))
}

export function shareText(part: number, total: number) {
  const value = share(part, total)
  return value === null ? '—' : value === 0 && part > 0 ? '<1%' : `${value}%`
}

/** "Sun 14 Dec" for a list of reports. */
export function dayText(date: string) {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay()
  return `${(WEEKDAYS[dow] ?? '').slice(0, 3)} ${Number(date.slice(8, 10))} ${monthShort(date)}`
}

/** The names of a project. A project called like its customer is named once. */
export function projectNames(customer: string, project: string, display: (customer: string) => string = name => name) {
  const first = text(customer)
  const second = text(project)
  const names = [first ? text(display(first)) || first : '', fold(second) !== fold(first) ? second : ''].filter(Boolean)
  return names.length ? names : ['Unassigned']
}

function safe<T>(compute: () => T): T | null {
  try {
    return compute()
  } catch {
    return null
  }
}

export function monthEnd(month: string) {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  return `${month}-${String(last).padStart(2, '0')}`
}

/** "1–23 Nov": the month through a date. */
function stretch(through: string) {
  const last = Number(through.slice(8, 10))
  return `${last > 1 ? `1–${last}` : '1'} ${monthShort(through)}`
}

function workdayDates(data: InsightMonth): string[] {
  const list = safe(() => workDays(data.month, data.days, data.holidays)) ?? []
  return Array.from(new Set(list.map(dayOf))).sort()
}

function makeSlice(data: InsightMonth, rows: InsightRow[], through: string, workdays: number, basis: Basis): Slice | null {
  const summary = safe(() => summarize(rows === data.rows ? data : { ...data, rows }, through))
  return summary && Number.isFinite(summary.total) ? { summary, rows, through, workdays, basis } : null
}

// Like-for-like stretch of an earlier month: its first `count` workdays, plus the non-workdays that follow them
// when today itself falls after the last elapsed workday. A month with fewer workdays is used in full and flagged.
function matchedSlice(data: InsightMonth, dates: string[], count: number, trailing: boolean): Slice | null {
  if (!dates.length) return null
  const end = monthEnd(data.month)
  if (dates.length < count) return makeSlice(data, data.rows, end, dates.length, 'short')
  const next = dates[count]
  const dayBeforeNext = next ? `${next.slice(0, 8)}${String(Number(next.slice(8, 10)) - 1).padStart(2, '0')}` : end
  const through = trailing ? dayBeforeNext : dates[count - 1]
  return makeSlice(data, data.rows.filter(row => dayOf(row) <= through), through, count, 'matched')
}

/** The six months of the screen, oldest first, with the selected one last. */
export function buildModel(months: string[], entries: Readonly<Record<string, MonthState>>, today: string): Model {
  const selected = months[months.length - 1] ?? ''
  const now = today.slice(0, 7)
  const when: Model['when'] = selected === now ? 'open' : selected > now ? 'ahead' : 'past'
  const ready = new Map<string, { data: InsightMonth; dates: string[] }>()
  for (const month of months) {
    const entry = entries[month]
    if (entry?.state === 'ready') ready.set(month, { data: entry.data, dates: workdayDates(entry.data) })
  }
  const soFar = when === 'open' ? (ready.get(selected)?.dates ?? []).filter(date => date <= today) : []
  const elapsed = soFar.length
  const trailing = elapsed > 0 && soFar[elapsed - 1] < today
  const views = months.map((month): MonthView => {
    const loaded = ready.get(month)
    if (!loaded) return { month, status: entries[month] ? 'error' : 'loading', data: null, dates: [], whole: null, like: null }
    const { data, dates } = loaded
    const whole =
      month === now
        ? makeSlice(data, data.rows.filter(row => dayOf(row) <= today), today, dates.filter(date => date <= today).length, 'to-date')
        : makeSlice(data, data.rows, monthEnd(month), dates.length, month > now ? 'ahead' : 'full')
    const like =
      when !== 'open' || month === selected ? whole : elapsed > 0 ? matchedSlice(data, dates, elapsed, trailing) : null
    return { month, status: whole ? 'ready' : 'error', data, dates, whole, like }
  })
  return { views, when, elapsed, matched: elapsed > 0 }
}

/** The compared stretch in words: "Nov 1–23", "all of Feb (16 workdays)" or "November". */
export function stretchName(prev: Slice, month: string) {
  if (prev.basis === 'matched') return stretch(prev.through)
  return prev.basis === 'short' ? `all of ${monthShort(month)} (${plural(prev.workdays, 'workday')})` : monthLong(month)
}

/** "15% less than Nov 1–23". Equal and unknown are neutral, and nothing earlier is never a percentage. */
export function compare(now: number, then: number, where: string): Compared {
  const diff = now - then
  const percent = then > 0 ? Math.round((diff * 100) / then) : null
  if (Math.abs(diff) < 1) return { tone: 'same', short: 'same', text: `Same as ${where}` }
  if (percent === null) return { tone: 'new', short: 'new', text: `Nothing reported in ${where}` }
  if (percent === 0) return { tone: 'same', short: 'about the same', text: `About the same as ${where}` }
  const tone = diff < 0 ? 'less' : 'more'
  return { tone, short: `${Math.abs(percent)}% ${tone}`, text: `${Math.abs(percent)}% ${tone} than ${where}` }
}

/** The same for one project, in hours: small projects make wild percentages. */
export function compareHours(now: number, then: number, where: string) {
  const diff = now - then
  if (then < 1) return `Nothing in ${where}`
  return Math.abs(diff) < 1 ? `Same as ${where}` : `${clock(Math.abs(diff))} ${diff < 0 ? 'less' : 'more'} than ${where}`
}

/** Why there is nothing to compare with. */
export function missingReason(view: MonthView | undefined, model: Model) {
  if (!view) return ''
  const name = monthLong(view.month)
  if (view.status === 'loading') return `Loading ${name}…`
  if (view.status === 'error') return `No comparison: ${name} did not load`
  if (model.when === 'open' && !model.elapsed) return 'No comparison yet: no workdays so far'
  return `No comparison: no workday calendar for ${name}`
}

/** The stretch a bar draws: the comparable one, or whole months when there is nothing to compare by. */
export const barSlice = (view: MonthView, model: Model) => (model.matched ? view.like : view.whole)

/** The exact numbers of one bar. */
export function barTip(view: MonthView) {
  const title = `${monthShort(view.month)} ${view.month.slice(0, 4)}`
  if (view.status === 'loading') return `${title}: loading`
  if (view.status === 'error' || !view.whole) return `${title}: did not load`
  const whole = clock(view.whole.summary.total)
  const slice = view.like ?? view.whole
  const total = clock(slice.summary.total)
  const days = plural(slice.workdays, 'workday')
  const part = `${stretch(slice.through)}, ${view.month.slice(0, 4)}: ${total}`
  if (slice.basis === 'matched') return `${part} (${days}) · full month ${whole}`
  if (slice.basis === 'to-date') return view.dates.length ? `${part} (${slice.workdays} of ${plural(view.dates.length, 'workday')})` : part
  if (slice.basis === 'ahead') return `${title}: ${total} reported ahead`
  if (slice.basis === 'short') return `${title}: ${total} in the full month, only ${days}`
  return `${title}: ${total} in the full month${slice.workdays ? ` (${days})` : ''}`
}

/** What the bars compare: "First 17 workdays of each month". */
export function chartBasis(model: Model, today: string) {
  if (model.matched) {
    const first = model.elapsed === 1 ? 'First workday' : `First ${model.elapsed} workdays`
    const short = model.views.some(view => view.like?.basis === 'short')
    const none = model.views.some(view => view.status === 'ready' && !view.like)
    return `${first} of each month${short ? ' · * shorter month, in full' : ''}${none ? ' · — no workday calendar' : ''}`
  }
  const open = model.views.find(view => view.month === today.slice(0, 7))
  return `Full months${open ? ` · ${monthShort(open.month)} to date` : ''}`
}

/** The projects of a slice with their tasks and reports, most hours first. */
export function projectLines(cur: Slice, prev: Slice | null): ProjectLine[] {
  const group = (rows: InsightRow[]) => {
    const groups = new Map<string, InsightRow[]>()
    for (const row of rows) {
      const key = getSharedProjectKey(text(row.customer), text(row.project))
      const list = groups.get(key)
      if (list) list.push(row)
      else groups.set(key, [row])
    }
    return groups
  }
  const sum = (rows: InsightRow[] = []) => rows.reduce((total, row) => total + row.minutes, 0)
  const now = group(cur.rows)
  const then = prev ? group(prev.rows) : null
  return cur.summary.projects.map(({ customer, project, minutes }) => {
    const key = getSharedProjectKey(customer, project)
    const reports = (now.get(key) ?? [])
      .map(row => ({ date: dayOf(row), from: text(row.from), to: text(row.to), task: text(row.task) || 'No task', comment: text(row.comment), minutes: row.minutes }))
      .sort((a, b) => b.date.localeCompare(a.date) || a.from.localeCompare(b.from))
    const tasks = new Map<string, number>()
    for (const report of reports) tasks.set(report.task, (tasks.get(report.task) ?? 0) + report.minutes)
    return {
      key,
      customer,
      project,
      minutes,
      tasks: Array.from(tasks, ([task, total]) => ({ task, minutes: total })).sort((a, b) => b.minutes - a.minutes || a.task.localeCompare(b.task)),
      reports,
      before: then ? sum(then.get(key)) : null
    }
  })
}

/** Projects of the compared stretch without any time in this month, most hours first. */
export function droppedProjects(cur: Slice, prev: Slice | null, limit = 2) {
  if (!prev) return []
  const now = new Set(cur.summary.projects.map(item => getSharedProjectKey(item.customer, item.project)))
  return prev.summary.projects.filter(item => item.minutes >= 1 && !now.has(getSharedProjectKey(item.customer, item.project))).slice(0, limit)
}

/** Goals need the month's complete HRS work calendar and a readable holiday list; null is a gap, which is never assumed. */
export function goalsFor(data: InsightMonth, today: string, commitments: Commitment[], rows: InsightRow[] = data.rows): Goal[] | null {
  if (!hasGoalCalendar(data.month, data.days, data.holidaysKnown === false ? null : data.holidays)) return null
  return safe(() => monthGoals(data.month, today, commitments, data.days, data.holidays, rows))
}

// An open month is measured against the pace expected so far, a finished one against the whole target.
function attainment(goal: Goal, complete: boolean) {
  const base = complete ? goal.target : goal.expected
  return base > 0 ? Math.round((goal.actual * 100) / base) : null
}

/** The line under a goal: the hours expected by now, and how far it was in the compared stretch. */
export function paceText(goal: Goal, model: Model, prev: Slice | null, earlier: Goal | undefined, where: string) {
  const parts: string[] = []
  const pace = model.when === 'open' && goal.status !== 'Starts later' ? attainment(goal, false) : null
  if (pace !== null) parts.push(`Expected by now ${clock(goal.expected)}, ${pace}% reached`)
  const then = earlier && prev ? attainment(earlier, prev.basis !== 'matched') : null
  if (then !== null) parts.push(`${where}: ${then}%`)
  return parts.join(' · ')
}

/** Deterministic, grounded suggestions, the most useful one first. */
export function buildTips(cur: Slice, prev: Slice | null, prevMonth: string, open: boolean, goals: Goal[], unlogged: number, calendar: boolean): Tip[] {
  const tips: Tip[] = []
  const now = cur.summary
  const total = now.total
  if (total <= 0) return tips
  const versus = !prev ? '' : prev.basis === 'matched' ? `${monthLong(prevMonth)} at the same point` : prev.basis === 'short' ? `all of ${monthLong(prevMonth)}` : monthLong(prevMonth)
  const factVersus = prev?.basis === 'matched' ? 'compared with the same point of the previous month' : 'compared with the previous month'

  if (open) {
    const behind = goals
      .filter(goal => goal.status === 'Behind' && goal.expected - goal.actual >= 1)
      .sort((a, b) => b.expected - b.actual - (a.expected - a.actual))
    const worst = behind[0]
    if (worst) {
      const gap = worst.expected - worst.actual
      const left = worst.daysLeft > 0 ? `, with about ${decimal(worst.daysLeft)} workdays of work still to log this month` : ''
      const others = behind.length - 1
      const more = others ? ` ${plural(others, 'more goal')} ${others === 1 ? 'is' : 'are'} behind too.` : ''
      tips.push({
        id: 'behind',
        score: 90 + Math.min(9, gap / 60),
        subject: { customer: worst.customer, project: worst.project },
        text: `is ${clock(gap)} behind the expected pace${left}.${more}`,
        fact: `A commitment is ${decimal(gap / 60)} hours behind the expected pace.`
      })
    }
    const active = goals.filter(goal => goal.status === 'On track' || goal.status === 'Ahead' || goal.status === 'Behind')
    const allocated = Math.round(active.reduce((sum, goal) => sum + goal.percent, 0))
    if (allocated > 100) {
      tips.push({
        id: 'allocation',
        score: 70,
        text: `Your goals add up to ${allocated}% of your target hours. Look at them with your manager.`,
        fact: `Active commitments add up to ${allocated} percent of target hours.`
      })
    }
  }

  if (unlogged > 0) {
    const one = unlogged === 1
    tips.push({
      id: 'unlogged',
      score: 80 + Math.min(9, unlogged),
      text: `${plural(unlogged, 'workday')} ${open ? 'so far ' : ''}${one ? 'has' : 'have'} no logged time; fill ${one ? 'it' : 'them'} in or record the absence.`,
      fact: one ? '1 elapsed workday has no logged time.' : `${unlogged} elapsed workdays have no logged time.`
    })
  }

  const unknownShare = share(now.unknown, total)
  if (unknownShare !== null && unknownShare >= 5 && now.unknown >= 30) {
    tips.push({
      id: 'unknown',
      score: 60 + Math.min(30, unknownShare) / 2,
      text: `${unknownShare}% of logged time (${clock(now.unknown)}) belongs to no customer and is not internal. Check those entries.`,
      fact: `Uncategorized time is ${unknownShare} percent of logged time.`
    })
  }

  // Today is still open. While every finished day is there, up to a day less is only today, and there is nothing to look for.
  const allowed = open && !unlogged && prev ? Math.max(FULL_DAY, prev.summary.total / Math.max(1, prev.workdays)) : 0
  const trend = (id: string, label: string, current: number, previous: number, base: number, hint: string) => {
    const percent = previous > 0 ? Math.round(((current - previous) * 100) / previous) : null
    if (percent === null || Math.abs(percent) < 10 || Math.abs(current - previous) < 60) return
    const up = percent > 0
    if (!up && previous - current <= allowed) return
    const size = Math.abs(percent)
    tips.push({
      id,
      score: base + Math.min(40, size) / 4,
      text: `${label} is ${up ? 'up' : 'down'} ${size}% versus ${versus} (${clock(previous)} to ${clock(current)})${!up && hint ? `; ${hint}` : ''}.`,
      fact: `${label} ${up ? 'increased' : 'decreased'} by ${size} percent ${factVersus}.`
    })
  }
  if (prev) {
    trend('client', 'Customer time', now.client, prev.summary.client, 50, 'check that all customer work is logged')
    trend('internal', 'Internal time', now.internal, prev.summary.internal, 40, '')
    trend('total', 'Total logged time', total, prev.summary.total, 35, open ? 'check for days still to log' : '')
  }

  const meetingShare = now.meetings === null ? null : share(now.meetings, total)
  if (meetingShare !== null && meetingShare >= 25) {
    const peak = weekdayName(now.peakDay)
    tips.push({
      id: 'meetings',
      score: 45 + Math.min(60, meetingShare) / 4,
      text: `Logged meetings take ${calendar ? '' : 'at least '}${meetingShare}% of your time${peak ? `, most on ${peak}s; consider protecting focus time that day` : '; consider protecting a daily focus block'}.`,
      fact: `Logged meetings take ${meetingShare} percent of logged time${peak ? ` and peak on ${peak}` : ''}.`
    })
  }

  if (now.averageClients >= 3) {
    tips.push({
      id: 'switching',
      score: 30 + Math.min(8, now.averageClients),
      text: `You average ${decimal(now.averageClients)} customers per logged day. Working in blocks for one customer means less switching.`,
      fact: `The average is ${decimal(now.averageClients)} clients per logged day.`
    })
  }

  const top = now.projects[0]
  const topShare = top ? share(top.minutes, total) : null
  if (top && now.projects.length > 1 && topShare !== null && topShare >= 60) {
    tips.push({
      id: 'focus',
      score: 20 + topShare / 10,
      subject: { customer: top.customer, project: top.project },
      text: `takes ${topShare}% of your logged time ${open ? 'so far' : 'this month'}; check that this matches your plan.`,
      fact: `The largest project takes ${topShare} percent of logged time.`
    })
  }

  return tips.sort((a, b) => b.score - a.score)
}

/** Fail closed: anything but up to three unique in-range indices of the local model falls back to the standard order. */
export function pickOrder(value: unknown, size: number): number[] {
  if (!Array.isArray(value) || value.length > VISIBLE_TIPS) return []
  const order: number[] = []
  for (const index of value) {
    if (!Number.isInteger(index) || index < 0 || index >= size || order.includes(index)) return []
    order.push(index)
  }
  return order
}

/**
 * Projects where the reporter and at least one colleague have time this month. Whose rows may be seen at all is
 * decided by the caller (employeeWorkloadBaseEntries); internal customers are never a shared project.
 */
export function sharedWithMe(entries: SharedProjectSourceEntry[], me: string, isInternal: (customer: string) => boolean): SharedProjectSummary[] {
  if (!me) return []
  return aggregateSharedProjects(entries).filter(
    row => row.employees.length > 1 && !isInternal(row.rawCustomer) && row.employees.some(person => person.employeeId === me)
  )
}
