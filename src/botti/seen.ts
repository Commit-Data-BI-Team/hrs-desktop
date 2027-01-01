import { rangeWords } from '../allocationDates'
import { shiftDay } from '../capForecast'
import { workDays, type Commitment } from '../commitments'
import { missingHours } from '../missingHours'
import { buildModel, monthEnd, monthTitle, projectNames, stretchName, type MonthState } from '../monthModel'
import { recentMonths, type InsightMonth, type InsightRow } from '../personalInsights'
import { named } from '../plainWords'
import { getSharedProjectKey } from '../sharedProjects'
import { leaveTask } from '../smartAbsence'
import { fold } from '../teamView'

// What there is to look at before anything is found: the month that is told, what it can be compared with, and every report and every day
// of the months around it. The caller supplies "today", and a month that did not load is never an empty one.

/** A cap of a project, or of a shared task when `task` is there. */
export type CapSeen = {
  customer: string
  project: string
  task?: string
  /** The shared task, as in missionId of a report. Without it the name of the task has to do. */
  id?: string
  minutes: number
  /** What everybody reported since the cap counts. null: not known. */
  used: number | null
  /** What everybody reported in these days, for the pace: best the last 20 workdays (paceWindow). Without it only the own pace is known. */
  recent?: { minutes: number; from: string; to: string } | null
  /** The first day that counts, or ''. */
  created?: string
}
/** Everything that is known. Only the months have to be there. About the rest nothing is said when it is missing, or null because it did not load. */
export type Known = {
  /** The months of the reports, best the six that end with the shown one. A month that is not here is still loading. */
  entries: Readonly<Record<string, MonthState>>
  /** The month in the header, YYYY-MM. */
  month: string
  /** The day in Israel. */
  today: string
  /** The name of a customer on this device. */
  shown?: NameOf
  /** The allocations of the person. The goals of a month follow from them. */
  goals?: Commitment[] | null
  caps?: CapSeen[] | null
  /** The meetings that are over and have no report. */
  open?: { date: string; minutes: number; subject: string }[] | null
  /** Holidays of the months to come, as far as they are known. */
  closed?: string[]
}

/** state: '' is a day off. today: not over, so it is not short yet. */
export type SeenDay = { date: string; target: number; minutes: number; state: '' | 'done' | 'short' | 'missing' | 'today' }
/** The told month beside the stretch of the month before that can be compared with it. workdays: without those of an absence. */
export type Pair = { now: InsightRow[]; then: InsightRow[]; workdays: [now: number, then: number] }
export type Seen = {
  today: string
  /** The present month is shown, so what is true right now can be said as well. */
  live: boolean
  /** The month that is told: the shown one, or the last full one while the present one has hardly begun. */
  month: string
  data: InsightMonth
  /** Workdays of it are still to come, or today is one. */
  open: boolean
  /** "December" and "December so far". */
  name: string
  soFar: string
  /** What it is compared with: "1–17 Nov" or "October". */
  then: string
  /** Both stretches as they are asked for: "1–17 Dec" and "1–17 Nov", "November 2025" and "October 2025". */
  asked: [now: string, then: string]
  /** The first and the last day of what it is compared with. */
  against: { from: string; to: string } | null
  /** Its reports through today. */
  now: InsightRow[]
  /**
   * The comparison. While the month is open it is there twice, through today and through yesterday: what is only true because today is not
   * over yet is no change. Empty when the month before is not known, and as long as nothing is reported: then everything would have changed.
   */
  pairs: Pair[]
  /** The months that are known without a gap up to the shown one, oldest first, with their reports and days through today. */
  months: string[]
  rows: InsightRow[]
  days: SeenDay[]
  /** Tasks with the same name in several projects of one customer: only the project tells them apart. And those that are called like their own project, which has others as well (isPart). */
  twins: Set<string>
  /** The holidays of this month are known. */
  sure: (month: string) => boolean
  dataOf: (month: string) => InsightMonth | null
}

/** A month says little before it has had a week of workdays. */
const YOUNG = 5
export const NOBODY = 'No customer'
export const inMonth = <T extends { date: string }>(items: T[], month: string) => items.filter(({ date }) => date.startsWith(month))
export const sum = (items: { minutes: number }[]) => items.reduce((all, { minutes }) => all + minutes, 0)
export const isLeave = ({ task }: { task?: string }) => leaveTask(task ?? '') !== null
export function groupBy<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) group.push(item)
    else groups.set(key(item), [item])
  }
  return groups
}
/** "December", and "December 2025" when that is another year. */
export const monthName = (month: string, today: string) => monthTitle(month).replace(` ${today.slice(0, 4)}`, '')
/** On a day of vacation or sickness no work was possible. */
const away = (rows: InsightRow[]) => [...groupBy(rows, ({ date }) => date).values()].filter(day => sum(day.filter(isLeave)) * 2 > sum(day)).length

/** null: the shown month did not load, so nothing is known about it. */
export function see({ entries, month: shown, today }: Known): Seen | null {
  const present = today.slice(0, 7), last = shown > present ? present : shown
  const dataOf = (month: string) => { const entry = entries[month]; return entry?.state === 'ready' ? entry.data : null }
  const names = recentMonths(last), gap = names.findIndex(name => !dataOf(name)), months = (gap < 0 ? names : names.slice(0, gap)).reverse()
  if (!months.length) return null
  const real = (rows: InsightRow[]) => rows.filter(({ date, minutes }) => date <= today && Number.isFinite(minutes) && minutes > 0).map((row): InsightRow => {
    const customer = row.customer.trim() || NOBODY
    return { ...row, customer, project: row.project.trim() || customer }
  })
  const rows = months.flatMap(name => real(dataOf(name)!.rows)).sort((a, b) => a.date.localeCompare(b.date) || (a.from ?? '').localeCompare(b.from ?? ''))
  const workOf = (name: string) => workDays(name, dataOf(name)!.days, dataOf(name)!.holidays)
  const young = last === present && months.length > 1 && workOf(last).filter(({ date }) => date < today).length < YOUNG
  const month = young ? months[months.length - 2] : last, before = recentMonths(month, 2)[1], open = month === present && workOf(month).some(({ date }) => date >= today)

  const compare = (through: string) => (months.includes(before) ? buildModel([before, month], entries, through).views : []), earlier = compare(today)[0]?.like
  const pairs = (earlier ? [today, ...(open ? [shiftDay(today, -1)] : [])] : []).flatMap((through): Pair[] => {
    const [{ like }, { whole }] = compare(through)
    if (!like || !whole || !inMonth(rows, month).length) return []
    const now = real(whole.rows), then = real(like.rows)
    return [{ now, then, workdays: [whole.workdays - away(now), like.workdays - away(then)] }]
  })
  const name = monthName(month, today), then = !earlier ? '' : earlier.basis === 'matched' ? stretchName(earlier, before) : monthName(before, today)
  const twins = new Set([...groupBy(rows, twinKey)].filter(([, items]) => new Set(items.map(projectKey)).size > 1).map(([key]) => key))
  for (const [, items] of groupBy(rows, projectKey)) if (new Set(items.map(taskKey)).size > 1) for (const row of items) if (fold(row.task ?? '') === fold(row.project)) twins.add(taskKey(row))
  return {
    today, month, open, name, then, pairs, months, rows, twins, dataOf, live: last === present, data: dataOf(month)!, now: inMonth(rows, month), soFar: open ? `${name} so far` : name,
    asked: [open ? rangeWords(`${month}-01`, today, today) : name, then], against: earlier ? { from: `${before}-01`, to: earlier.through } : null, sure: name => dataOf(name)?.holidaysKnown !== false,
    days: months.flatMap(name => {
      const { days, holidays, reported = [] } = dataOf(name)!, logged = new Map(reported.map(date => [date, 0]))
      for (const { date, minutes } of inMonth(rows, name)) logged.set(date, (logged.get(date) ?? 0) + minutes)
      const targets = new Map(workOf(name).map(day => [day.date, day.minutes])), gaps = missingHours(name, today, days, holidays, logged)
      const states = new Map<string, SeenDay['state']>([...gaps.empty.map(({ date }) => [date, 'missing'] as const), ...gaps.short.map(({ date }) => [date, 'short'] as const)])
      return Array.from({ length: Number((monthEnd(name) < today ? monthEnd(name) : today).slice(8)) }, (_, i): SeenDay => {
        const date = `${name}-${String(i + 1).padStart(2, '0')}`, target = targets.get(date) ?? 0, minutes = logged.get(date) ?? 0
        return { date, target, minutes, state: states.get(date) ?? (!target ? '' : date === today && minutes < target ? 'today' : 'done') }
      })
    })
  }
}

// ---------- names ----------
export type Place = Pick<InsightRow, 'customer' | 'project' | 'task'>
export type NameOf = (customer: string) => string
/** A Hebrew name keeps its own direction inside an English sentence. */
export const inLine = (name: string) => (/[\u0590-\u08ff]/.test(name) ? named(name) : name)
export const customerKey = ({ customer }: Place) => fold(customer)
export const projectKey = ({ customer, project }: Place) => getSharedProjectKey(customer, project)
export const taskKey = (place: Place) => `${projectKey(place)}\u0000${fold(place.task ?? '')}`
const twinKey = (place: Place) => `${customerKey(place)}\u0000${fold(place.task ?? '')}`
/** It has the name of its project, which has other tasks as well. */
export const isPart = (place: Place, twins: Set<string>) => twins.has(taskKey(place))
/** "Acme", "Acme / Web shop" and "Acme · Search", or "Acme / Web shop · Search" when another project has a task of that name, and "Acme · task Web shop" for one that has the name of its project but is only a part of it. */
export const customerName = ({ customer }: Place, shown: NameOf) => inLine(shown(customer).trim() || customer)
export const projectName = ({ customer, project }: Place, shown: NameOf) => projectNames(customer, project, shown).map(inLine).join(' / ')
export const taskName = (place: Place, shown: NameOf, twins: Set<string>) =>
  `${customerName(place, shown)}${twins.has(twinKey(place)) ? ` / ${inLine(place.project)}` : ''}${place.task?.trim() ? ` · ${isPart(place, twins) ? 'task ' : ''}${inLine(place.task.trim())}` : ''}`
/** The same names in a question, so that the app finds them again. */
export const projectAsked = ({ customer, project }: Place, shown: NameOf) => [shown(customer), ...(fold(project) === fold(customer) ? [] : [project])].join(' ')
export const taskAsked = (place: Place, shown: NameOf, twins: Set<string>) => [twins.has(twinKey(place)) ? projectAsked(place, shown) : shown(place.customer), place.task?.trim() ?? ''].filter(Boolean).join(' ')
