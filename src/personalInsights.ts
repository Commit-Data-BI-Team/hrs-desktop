import { weekday, workDays, type OwnTime, type WorkDay } from './commitments'
import { missingHours, type MissingDay } from './missingHours'
import { getSharedProjectKey } from './sharedProjects'

// Personal month insights. Every InsightMonth holds the HRS rows of the one
// signed-in reporter, never Jira. Pure calculations in minutes over
// YYYY-MM-DD strings: no React, no clock and no time zones.

export type InsightRow = OwnTime & {
  category: 'client' | 'internal' | 'unknown'
  meeting: boolean
  /** The report itself, for the lists inside a project. */
  task?: string
  taskId?: number
  comment?: string
  from?: string
  to?: string
  /** The shared task that it counts in, and the Jira issue of that task or of its work log. */
  missionId?: string
  issueKey?: string
}
/** calendar: whether the meeting source for this month was readable. */
export type InsightMonth = {
  month: string
  days: WorkDay[]
  holidays: string[]
  rows: InsightRow[]
  calendar: boolean
  /** false when the no-work holiday list could not be read; goals are then withheld. */
  holidaysKnown?: boolean
  /** HRS did not name some of the tasks. Their hours stand under their project, as if that were a customer. */
  namesKnown?: false
  /** Dates with at least one HRS report, a zero-minute one included. Without it the dates of `rows` count. */
  reported?: string[]
  /** Fingerprint of the month as HRS returned it, so an edit elsewhere is noticed. */
  token?: string
}
/** What the month looks like by day, for "14 days reported · 2 days missing". */
export type MonthDays = {
  /** Days with a report through today; all of them in a month that has not started. */
  reported: number
  /** Finished workdays without any report, first one first. */
  missing: MissingDay[]
  /** Minutes already reported for days after today; never part of the month's total so far. */
  later: number
}
export type Summary = {
  month: string
  total: number
  client: number
  internal: number
  unknown: number
  meetings: number | null
  peakDay: number | null
  averageClients: number
  workdays: number
  projects: { customer: string; project: string; minutes: number }[]
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/**
 * Summarizes what was logged in the month through today, weekends included and
 * nothing after today. `limit` N also stops at the month's Nth eligible working
 * day (inclusive), so an earlier month can be compared over the same stretch:
 * pass the current month's `workdays`.
 *
 * - meetings is part of the total, never added to it. Without a calendar it is
 *   null (unknown) unless rows were explicitly tagged as meetings, in which
 *   case it is that tagged time, a lower bound.
 * - peakDay is the weekday (0 Sunday to 6 Saturday) with the most meeting time.
 * - averageClients is the average number of distinct client customers per
 *   reported day.
 * - workdays counts the eligible working days in the summarized stretch.
 */
export function summarize(data: InsightMonth, today: string, limit?: number): Summary {
  const work = workDays(data.month, data.days, data.holidays)
  let cutoff = typeof today === 'string' ? today.slice(0, 10) : ''
  if (limit !== undefined) {
    const nth = limit >= 1 ? (work[Math.floor(limit) - 1]?.date ?? cutoff) : ''
    if (nth < cutoff) cutoff = nth
  }

  const totals = { client: 0, internal: 0, unknown: 0 }
  const byWeekday = [0, 0, 0, 0, 0, 0, 0]
  const clients = new Map<string, Set<string>>()
  const shares = new Map<string, { customer: string; project: string; minutes: number }>()
  let tagged = 0
  for (const row of data.rows) {
    const date = typeof row.date === 'string' ? row.date.slice(0, 10) : ''
    const minutes = Number(row.minutes)
    const dow = weekday(date)
    if (!date.startsWith(data.month + '-') || date > cutoff || Number.isNaN(dow)) continue
    if (!Number.isFinite(minutes) || minutes <= 0) continue
    const customer = text(row.customer) || 'No customer'
    const project = text(row.project) || customer
    const category =
      row.category === 'client' || row.category === 'internal' ? row.category : 'unknown'
    totals[category] += minutes
    if (row.meeting === true) {
      tagged += minutes
      byWeekday[dow] += minutes
    }
    const seen = clients.get(date) ?? new Set<string>()
    if (category === 'client') seen.add(getSharedProjectKey(customer))
    clients.set(date, seen)
    const key = getSharedProjectKey(customer, project)
    const share = shares.get(key) ?? { customer, project, minutes: 0 }
    share.minutes += minutes
    shares.set(key, share)
  }

  const client = Math.round(totals.client)
  const internal = Math.round(totals.internal)
  const unknown = Math.round(totals.unknown)
  let distinct = 0
  for (const seen of clients.values()) distinct += seen.size
  return {
    month: data.month,
    total: client + internal + unknown,
    client,
    internal,
    unknown,
    meetings: data.calendar || tagged > 0 ? Math.round(tagged) : null,
    peakDay: tagged > 0 ? byWeekday.indexOf(Math.max(...byWeekday)) : null,
    averageClients: clients.size ? Math.round((distinct / clients.size) * 100) / 100 : 0,
    workdays: work.filter(d => d.date <= cutoff).length,
    projects: Array.from(shares.values())
      .map(share => ({ ...share, minutes: Math.round(share.minutes) }))
      .sort(
        (a, b) =>
          b.minutes - a.minutes ||
          a.customer.localeCompare(b.customer) ||
          a.project.localeCompare(b.project)
      )
  }
}

/** Reported and missing days of one month. The same rule as everywhere: today is still open, so it is never missing. */
export function monthDays(data: InsightMonth, today: string): MonthDays {
  const now = today.slice(0, 10)
  const ahead = data.month > now.slice(0, 7)
  const logged = new Map<string, number>()
  const inMonth = (date: string) => date.startsWith(`${data.month}-`)
  for (const item of data.reported ?? []) {
    const date = text(item).slice(0, 10)
    if (inMonth(date)) logged.set(date, 0)
  }
  let later = 0
  for (const row of data.rows) {
    const date = text(row.date).slice(0, 10)
    const minutes = Number(row.minutes)
    if (!inMonth(date) || !Number.isFinite(minutes) || minutes <= 0) continue
    logged.set(date, (logged.get(date) ?? 0) + minutes)
    if (!ahead && date > now) later += minutes
  }
  return {
    reported: ahead ? logged.size : Array.from(logged.keys()).filter(date => date <= now).length,
    missing: missingHours(data.month, now, data.days, data.holidays, logged).empty,
    later: Math.round(later)
  }
}

/** The month of `today` and the months before it, newest first (six by default). */
export function recentMonths(today: string, count = 6): string[] {
  const m = /^(\d{4})-(\d{2})/.exec(today)
  if (!m) return []
  const index = Number(m[1]) * 12 + Number(m[2]) - 1
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, i) => {
    const at = index - i
    return `${String(Math.floor(at / 12)).padStart(4, '0')}-${String((at % 12) + 1).padStart(2, '0')}`
  })
}

/**
 * Whether goal targets can be calculated with nothing assumed. `holidays` is null when the no-work
 * list could not be read. Every date appears at most once, and each Sunday-to-Thursday date outside
 * the no-work list has an HRS day that is an HRS holiday or carries a finite, non-negative minimum
 * (zero is a valid day off). Anything else is a calendar gap, never a nine-hour day.
 */
export function hasGoalCalendar(month: string, days: WorkDay[], holidays: string[] | null): boolean {
  if (!Array.isArray(days) || !Array.isArray(holidays)) return false
  const key = (value: unknown) => (typeof value === 'string' ? value.slice(0, 10) : '')
  const calendar = new Map<string, WorkDay>()
  for (const item of days) {
    const date = key(item?.date)
    if (calendar.has(date)) return false
    calendar.set(date, item)
  }
  const closed = new Set(holidays.map(key))
  let found = false
  for (let n = 1; n <= 31; n++) {
    const date = `${month}-${String(n).padStart(2, '0')}`
    const dow = weekday(date)
    if (Number.isNaN(dow)) continue
    found = true
    if (dow > 4 || closed.has(date)) continue
    const info = calendar.get(date)
    if (!info) return false
    const hours = info.minWorkLog
    if (!info.isHoliday && !(typeof hours === 'number' && Number.isFinite(hours) && hours >= 0)) return false
  }
  return found
}
