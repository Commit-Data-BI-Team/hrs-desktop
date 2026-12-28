import { clock } from './clock'
import { weekday } from './commitments'

// When does a project cap run out? Pure: minutes over YYYY-MM-DD strings. The caller supplies "today" (the Israel
// day), the closed days (yom tov) and the usage, so nothing here reads a clock or the network.
//
// A cap is used by everybody, over all time, from the day its budget was created. The two server functions of
// supabase/migrations/006_atomic_report_sync.sql count alike: get_project_report_usage (what the app shows) moves any
// range forward to that day and returns it as startDate, and reserve_report_capacity (what refuses a report) starts on
// the same day. For a manager the two numbers therefore agree, except for reservations of the last 15 minutes.

/** The present pace looks at this many finished workdays. */
export const PACE_WORKDAYS = 20
/** One full-time day in minutes, as in the allocations. */
export const FULL_DAY = 9 * 60

export type Closed = ReadonlySet<string>
export type CapForecast =
  /** Nothing is left; over is what was reported beyond the cap. */
  | { kind: 'used'; over: number }
  /** Hours are left, but nobody reports on the project. */
  | { kind: 'idle'; left: number }
  /** The cap is reached on this day. */
  | { kind: 'until'; left: number; date: string }
  /** Not reached within 12 months. */
  | { kind: 'far'; left: number }
export type PaceNeeded =
  | { kind: 'pace'; minutes: number; workdays: number }
  | { kind: 'used' }
  | { kind: 'past' }
  | { kind: 'far' }
  | { kind: 'no-workdays' }

type CapUse = { cap: number; used: number; today: string; closed: Closed; /** Already reported for today, and part of used. */ doneToday?: number }

const EPSILON = 1e-6
const amount = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

export function shiftDay(date: string, days: number) {
  const at = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + days))
  return at.toISOString().slice(0, 10)
}

const isDay = (date: unknown): date is string => typeof date === 'string' && !Number.isNaN(weekday(date))
/** The last day a forecast looks at: the same day next year. */
export const horizon = (today: string) => `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`

/** Sunday to Thursday, and not a closed day. */
export const isWorkday = (date: string, closed: Closed) => weekday(date) <= 4 && !closed.has(date)

/** Workdays from the first to the last day, both included. */
export function countWorkdays(from: string, to: string, closed: Closed) {
  if (!isDay(from) || !isDay(to)) return 0
  let count = 0
  for (let date = from; date <= to; date = shiftDay(date, 1)) if (isWorkday(date, closed)) count += 1
  return count
}

/** Every YYYY-MM that has a day in the range. */
export function monthsBetween(from: string, to: string) {
  const months: string[] = []
  if (!isDay(from) || !isDay(to)) return months
  for (let month = from.slice(0, 7); month.length === 7 && month <= to.slice(0, 7); ) {
    months.push(month)
    const [year, number] = month.split('-').map(Number)
    month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`
  }
  return months
}

/** From the first of the last finished workdays through yesterday. Today is not over, so it says nothing about the pace. */
export function paceWindow(today: string, closed: Closed, workdays = PACE_WORKDAYS) {
  const to = shiftDay(today, -1)
  let from = to
  let found = 0
  // A year is far more than any run of holidays; it only ends the search when every day is closed.
  for (let date = to, steps = 0; found < workdays && steps < 366; date = shiftDay(date, -1), steps += 1) {
    if (!isWorkday(date, closed)) continue
    found += 1
    from = date
  }
  return { from, to }
}

/**
 * Minutes a workday that everybody together reported. `start` is the first day that counts: the first day of the
 * window, or later when the cap or the project is younger. Null when there is nothing to divide.
 */
export function paceOf(minutes: number, window: { from: string; to: string }, closed: Closed, start = window.from): { minutes: number; workdays: number } | null {
  const workdays = countWorkdays(start > window.from ? start : window.from, window.to, closed)
  return workdays > 0 && amount(minutes) > 0 ? { minutes: minutes / workdays, workdays } : null
}

/**
 * The day on which the cap is reached at this pace. Today is the first workday, less what was already reported
 * today, so the answer does not jump a day ahead in the evening.
 */
export function capForecast({ cap, used, today, closed, doneToday, pace }: CapUse & { pace: number }): CapForecast {
  const left = Math.round(amount(cap) - amount(used))
  if (left <= 0) return { kind: 'used', over: Math.max(0, -left) }
  const daily = amount(pace)
  if (!daily) return { kind: 'idle', left }
  const last = horizon(today)
  let sum = 0
  for (let date = today; date <= last; date = shiftDay(date, 1)) {
    if (!isWorkday(date, closed)) continue
    sum += date === today ? Math.max(0, daily - amount(doneToday)) : daily
    if (sum + EPSILON >= left) return { kind: 'until', left, date }
  }
  return { kind: 'far', left }
}

/** The hours a workday that use up the rest of the cap exactly on this day. */
export function paceNeeded({ cap, used, today, closed, doneToday, by }: CapUse & { by: string }): PaceNeeded {
  const left = Math.round(amount(cap) - amount(used))
  if (left <= 0) return { kind: 'used' }
  if (!isDay(by) || by < today) return { kind: 'past' }
  if (by > horizon(today)) return { kind: 'far' }
  const later = countWorkdays(shiftDay(today, 1), by, closed)
  if (!isWorkday(today, closed)) {
    return later ? { kind: 'pace', minutes: left / later, workdays: later } : { kind: 'no-workdays' }
  }
  const done = amount(doneToday)
  // Today is already past the pace that the rest needs: only the days after it carry the rest.
  if (later && left / later <= done) return { kind: 'pace', minutes: left / later, workdays: later }
  return { kind: 'pace', minutes: (left + done) / (later + 1), workdays: later + 1 }
}

/**
 * Hours as people type them, in minutes: 3, 3:30, 3.5, 3,5 or :30. Undefined when empty, null when it is not a number
 * of hours or above the limit, so a half typed or silly value is told apart from "nothing" and never becomes NaN.
 */
export function parseHours(value: string, limit = 10_000): number | null | undefined {
  const raw = value.replace(/[\u200e\u200f\s]/g, '')
  if (!raw) return undefined
  const clock = /^(\d{0,5}):([0-5]?\d?)$/.exec(raw)
  const decimal = /^(?:\d{1,5}(?:[.,]\d{0,3})?|[.,]\d{1,3})$/.exec(raw)
  if (!clock && !decimal) return null
  if (clock && !clock[1] && !clock[2]) return null
  const minutes = clock ? Number(clock[1] || 0) * 60 + Number(clock[2] || 0) : Math.round(Number(raw.replace(',', '.')) * 60)
  return minutes <= limit * 60 ? minutes : null
}

/** Hours as they stand in a field: 40, or 40:30. */
export const hoursShown = (hours: string | number) => typeof hours === 'string' || Number.isInteger(hours) ? String(hours) : clock(hours * 60)
/** What stands in such a field, in hours. Undefined when it is empty, null when it is no number of hours. */
export function typedHours(hours: string | number) {
  const minutes = parseHours(hoursShown(hours), 100_000)
  return minutes ? minutes / 60 : minutes
}

/** A share of a full-time person in percent, above 0 and up to 100. Undefined when empty, null when silly. */
export function parseShare(value: string): number | null | undefined {
  const raw = value.replace(/[\u200e\u200f\s%]/g, '')
  if (!raw) return undefined
  if (!/^\d{1,3}(?:[.,]\d{0,2})?$/.test(raw)) return null
  const percent = Number(raw.replace(',', '.'))
  return percent > 0 && percent <= 100 ? percent : null
}

/** What is typed in What if. hours is null until it is changed: then it is the present pace, exactly and not as shown. */
export type WhatIfInput = { share: string; hours: string | null; more: string; by: string }

/** Recalculates one cap with a person more, another pace or more hours. Nothing is saved, and silly input is marked. */
export function whatIf(state: CapUse & { pace: number }, input: WhatIfInput) {
  const share = parseShare(input.share)
  const hours = input.hours === null ? amount(state.pace) : parseHours(input.hours)
  const more = parseHours(input.more)
  const bad = { share: share === null, hours: hours === null, more: more === null }
  const cap = amount(state.cap) + (more ?? 0)
  const pace = (hours ?? 0) + ((share ?? 0) * FULL_DAY) / 100
  return {
    bad,
    pace,
    left: cap - amount(state.used),
    forecast: bad.share || bad.hours || bad.more ? null : capForecast({ ...state, cap, pace }),
    needed: input.by && !bad.more ? paceNeeded({ ...state, cap, by: input.by }) : null
  }
}
