import { dayWords, rangeWords } from '../allocationDates'
import { shiftDay } from '../capForecast'
import { weekday } from '../commitments'
import { monthEnd, monthTitle } from '../monthModel'
import { recentMonths } from '../personalInsights'
import type { Query, Table } from './contract'
import { either } from './names'

// The time of a question, and how sums become the rows of a table. Every cell is final: an engine only repeats it.

/** At most so many rows go to an engine, and so many months are read for one time. */
export const ROWS = 40, MONTHS = 12
const TEAM_MONTHS = 3
export const NONE = '—'

export type Span = {
  from: string
  to: string
  /** The last day that was asked for when it is still to come: those days are not counted. '' otherwise. */
  until: string
  notes: string[]
}
/** An engine can say 31 November, and the year 1 for a time without a beginning. */
export const realDay = (date: string) =>
  !date.startsWith('20') ? '' : !Number.isNaN(weekday(date)) ? date : /^\d{4}-(?:0[1-9]|1[0-2])-/.test(date) ? monthEnd(date.slice(0, 7)) : ''

/** The days that count. What is still to come counts only when the question is about nothing else. */
export function spanOf(from: string, to: string, today: string, months = MONTHS): Span {
  if (from && to && from > to) [from, to] = [to, from]
  // 9999, or a year for which nobody reports yet, is a time without an end. What still comes until the end of the next month is enough.
  const open = /^\d/.test(to) && to > shiftDay(today, 400), soon = monthEnd(shiftDay(monthEnd(today.slice(0, 7)), 1).slice(0, 7))
  let first = realDay(from), last = open ? '' : realDay(to)
  if (!last) last = first > today ? monthEnd(first.slice(0, 7)) : open ? soon : today
  const until = first <= today && last > today ? last : '', end = until ? today : last
  const start = `${recentMonths(end, months)[months - 1]}-01`, notes: string[] = []
  if (!first) notes.push(`Only the last ${months} months.`)
  else if (first < start) notes.push(`Not more than ${months} months at once, so from ${rangeWords(start, start, '')}.`)
  if (first < start) first = start
  return { from: first, to: end, until, notes }
}
export const within = ({ from, to }: Pick<Span, 'from' | 'to'>, date: string) => from <= date && date <= to
/** "1–27 Dec 2026", always with the year. */
export const when = ({ from, to }: Pick<Span, 'from' | 'to'>) => (from === to ? dayWords(from, '') : rangeWords(from, to, ''))

export type Period = 'day' | 'week' | 'month'
export const isPeriod = (by: string): by is Period => by === 'day' || by === 'week' || by === 'month'
/** The first day of a week, which is a Sunday, or the month. */
const startOf = { day: (date: string) => date, week: (date: string) => shiftDay(date, -weekday(date)), month: (date: string) => date.slice(0, 7) }
/** Every day, week or month of a time, in order. The first and the last week can be shorter. without: months of which nothing is known. */
export function periods(by: Period, { from, to }: Span, without: string[] = []) {
  const found = new Map<string, { from: string; to: string }>()
  for (let date = from; date <= to; date = shiftDay(date, 1)) {
    if (without.includes(date.slice(0, 7))) continue
    const key = startOf[by](date), open = found.get(key)
    if (open) open.to = date
    else found.set(key, { from: date, to: date })
  }
  return found
}
export const periodOf = (by: Period, date: string) => startOf[by](date)
export const periodName = (by: Period, { from, to }: { from: string; to: string }, today: string) =>
  by === 'month' ? monthTitle(from) : from === to ? dayWords(from, today) : rangeWords(from, to, today)

/** A number of a group. all: the same number of everything, for a share. part: it is one, so it says nothing about a single group. */
export type Column<T> = { head: string; value: (items: T[]) => number | null; text: (value: number, all: number) => string; part?: true }
export type Group<T> = { cells: string[]; items: T[] }
const cell = <T>({ value, text }: Column<T>, items: T[], base: T[]) => {
  const found = value(items)
  return found === null ? NONE : text(found, value(base) ?? 0)
}

type Rows<T> = {
  title: string
  heads: string[]
  groups: Group<T>[]
  columns: Column<T>[]
  notes?: string[]
  /** What the sums cover, when it is more than the groups. */
  all?: T[]
  /** What a share is a share of, when it is not the sum. */
  base?: T[]
  /** What stands in front of the sums. "3 days" is said for a single row, too. */
  first?: string
  /** The rows follow the time, so the oldest are left out. */
  newest?: boolean
}
export function tabulate<T>({ title, heads, groups, columns: wanted, notes = [], all = groups.flatMap(({ items }) => items), base = all, first = 'Total', newest = false }: Rows<T>): Table {
  const more = groups.length - ROWS, shown = more <= 0 ? groups : newest ? groups.slice(more) : groups.slice(0, ROWS)
  const columns = groups.length === 1 && base === all ? wanted.filter(({ part }) => !part) : wanted
  return {
    title,
    head: [...heads, ...columns.map(({ head }) => head)],
    rows: shown.map(({ cells, items }) => [...cells, ...columns.map(column => cell(column, items, base))]),
    total: groups.length > (first === 'Total' ? 1 : 0) ? [first, ...heads.slice(1).map(() => ''), ...columns.map(column => cell(column, all, base))] : [],
    notes: more > 0 ? [`and ${more} more${newest ? ', earlier' : ''}`, ...notes] : notes
  }
}

export const total = (items: { minutes: number }[]) => items.reduce((sum, item) => sum + item.minutes, 0)
export const given = (names: string[]) => [...new Set(names.map(name => name.trim()).filter(Boolean))]
export const several = (names: string[], most = 3) => names.slice(0, most).join(', ') + (names.length > most ? ` and ${names.length - most} more` : '')
export const nothing = (title: string, notes: string[]): Table => ({ title, head: [], rows: [], total: [], notes })

type Times = Pick<Query, 'from' | 'to' | 'versusFrom' | 'versusTo'>
export const isCompared = (q: Times) => Boolean(q.versusFrom || q.versusTo)
/** One time or two. For a team "always" is short, because every person and month is a request of its own. */
export const spansOf = (q: Times, today: string, team = false) =>
  [[q.from, q.to], ...(isCompared(q) ? [[q.versusFrom, q.versusTo]] : [])].map(([from, to]) => spanOf(from, to, today, team && !from ? TEAM_MONTHS : undefined))
/** "export" or "ייצוא" */
export const quoted = (words: string) => either(words).map(word => `"${word}"`).join(' or ')
export const titled = (what: string, spans: Span[], { by = '', names = '', words = '' }) =>
  `${what}${by && ` by ${by}`}${names && ` for ${names}`}${words && ` with ${quoted(words)}`}, ${spans.map(when).join(' and ')}`

/** Both numbers, the difference and what it is in percent. An unknown one is compared with nothing. */
export function against(now: number | null, then: number | null, text: (value: number) => string) {
  if (now === null || then === null) return [now === null ? NONE : text(now), then === null ? NONE : text(then), NONE, NONE]
  const [a, b] = [Math.round(now), Math.round(then)], diff = a - b, percent = b > 0 ? Math.round((diff * 100) / b) : null
  const signed = (value: number, words: string) => (value > 0 ? '+' : value < 0 ? '-' : '') + words
  return [text(a), text(b), signed(diff, text(Math.abs(diff))), percent === null ? (a > 0 ? 'new' : NONE) : signed(percent, `${Math.abs(percent)}%`)]
}
