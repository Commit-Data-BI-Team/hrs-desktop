import type { Span } from '../../ai/tables'
import { dayWords, rangeWords } from '../../allocationDates'
import { shiftDay } from '../../capForecast'
import { weekday } from '../../commitments'
import { monthEnd, monthTitle } from '../../monthModel'
import { fold } from '../../teamView'
import type { Behind, Cell, Dimension } from '../page'
import { partOf, type Col, type Row, type Sheet } from './sheet'

// What things are added up by. A dimension says where an item belongs, and which of its values are there even without anything. So any two
// of them can be put together, for reports, days and meetings alike.

type Value = { key: string; cells: Cell[] }
export type By<T> = {
  of: Dimension
  /** What it is called, and then whose it is. One with a value takes it from everything that belongs there, and not from the first item. */
  cols: Col<T>[]
  /** Where an item belongs. It can be whole in several places, as a meeting of two people, or in parts, as a report of three hours. A key '' is nowhere. */
  places: (item: T) => (Value & { item: T })[]
  /** Of a time: where a day belongs. */
  day?: (date: string) => Value
  /** The values that are there without anything, too, in their order. used: the keys that have something. */
  every?: (days: string[], used: string[]) => Value[]
}
/** Every day that is asked for, and the months of them that did not load. */
export type Time = { days: string[]; gone: string[] }
export function daysOf({ from, to }: Pick<Span, 'from' | 'to'>) { const days: string[] = []; for (let date = from; date <= to; date = shiftDay(date, 1)) days.push(date); return days }

// ---------- times ----------
export type TimeBy = 'day' | 'week' | 'month' | 'weekday'
/** A week by its Sunday, a month by its first day. */
const START: Record<TimeBy, (date: string) => Cell> = { day: date => date, week: date => shiftDay(date, -weekday(date)), month: date => `${date.slice(0, 7)}-01`, weekday }
export const isTimeBy = (of: string): of is TimeBy => of in START
const TIMES = (['day', 'week', 'weekday', 'month'] as const).map(of => ({ of, name: of[0].toUpperCase() + of.slice(1) }))
/** What a table with a row for each day has besides, so that a calendar can be drawn from it. */
export const calendar = <T>(dateOf: (item: T) => string): Col<T>[] => TIMES.slice(1).map(({ of, name }) => ({ name, kind: of, quiet: true, cell: item => START[of](dateOf(item)) }))
export function byTime<T extends { date: string }>(of: TimeBy): By<T> {
  const day = (date: string): Value => { const start = START[of](date); return { key: String(start), cells: of === 'day' ? TIMES.map(time => START[time.of](date)) : [start] } }
  return {
    of, day, cols: TIMES.filter(time => time.of === of || of === 'day').map(({ of: kind, name }) => ({ name, kind, quiet: kind !== of })), places: item => [{ ...day(item.date), item }],
    // Of the days only those with something, or an average would count every Saturday.
    every: (days, used) => of === 'day' ? [...used].sort().map(day) : of === 'weekday' ? [...new Set(['0', '1', '2', '3', '4', ...used])].sort().map(key => ({ key, cells: [Number(key)] })) : [...new Map(days.map(date => { const value = day(date); return [value.key, value] })).values()]
  }
}
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const timeAt = (minutes: number) => [Math.floor(minutes / 60) % 24, minutes % 60].map(value => String(value).padStart(2, '0')).join(':')
/** The hours of a day, from the first to the last one that has something. Each has the minutes that a report was in it. */
export function byHour<T extends Pick<Behind, 'from' | 'to' | 'minutes'>>(): By<T> {
  type Parts = ReturnType<By<T>['places']>
  // A meeting of two people is asked for twice, and its parts are the same ones for both.
  const known = new WeakMap<T, Parts>()
  const parted = (item: T) => {
    const start = minutesOf(item.from), length = (minutesOf(item.to) - start + 1440) % 1440 || 1440, parts: Parts = []
    for (let at = start; at < start + length;) {
      const hour = Math.floor(at / 60), end = Math.min(start + length, (hour + 1) * 60)
      const piece = { from: timeAt(at), to: timeAt(end), minutes: ((end - at) * item.minutes) / length }
      parts.push({ key: String(hour % 24), cells: [hour % 24], item: partOf(item, { ...item, ...piece }, piece) })
      at = end
    }
    known.set(item, parts)
    return parts
  }
  return {
    of: 'hour', cols: [{ name: 'Hour', kind: 'hour' }], places: item => known.get(item) ?? parted(item),
    every: (_, used) => { const hours = used.map(Number), first = Math.min(...hours); return hours.length ? Array.from({ length: Math.max(...hours) - first + 1 }, (_, i) => ({ key: String(first + i), cells: [first + i] })) : [] }
  }
}

// ---------- names ----------
export const byName = <T>(of: Dimension, cols: Col<T>[], values: (item: T) => Value | Value[]): By<T> => ({ of, cols, places: item => [values(item)].flat().map(value => ({ ...value, item })) })
const NOWHERE = { english: 'Not sorted', hebrew: 'ללא סיווג' }
/** What is in no category, in the language of the categories. */
export const notSorted = (groupOf: ReadonlyMap<string, string>) => ([...groupOf.values()].some(name => /[א-ת]/.test(name)) ? NOWHERE.hebrew : NOWHERE.english)
export const isNotSorted = (name: string) => Object.values(NOWHERE).some(own => fold(own) === fold(name))
/** The categories of an engine, for whatever it sorted into them. */
export const byGroup = <T>(name: string, groupOf: ReadonlyMap<string, string>, inner: By<T>): By<T> => {
  const rest = notSorted(groupOf)
  return { of: 'group', cols: [{ name, kind: 'name', of: 'group' }], places: item => inner.places(item).map(({ key, item: part }) => { const group = groupOf.get(key) ?? ''; return { key: fold(group), cells: [group || rest], item: part } }) }
}

// ---------- rows ----------
type Some<T> = Value & { items: T[] }
/** How much a group has: the first number counts, and then the next one. */
export type Size<T> = (items: T[]) => number[]
function placed<T>(items: T[], by: By<T>) {
  const found = new Map<string, Some<T>>()
  for (const item of items) for (const { key, cells, item: part } of by.places(item)) {
    const own = found.get(key)
    if (!own) found.set(key, { key, cells, items: [part] })
    // Two people of one meeting can be in one category.
    else if (own.items[own.items.length - 1] !== part) own.items.push(part)
  }
  return found
}
/** The values of a dimension: times in their order, and names with the most first. What belongs nowhere stands at the end. */
function valuesOf<T>(items: T[], by: By<T>, days: string[], size: Size<T>): Some<T>[] {
  const found = placed(items, by)
  if (by.every) return by.every(days, [...found.keys()]).map(value => found.get(value.key) ?? { ...value, items: [] })
  const more = (a: number[], b: number[]) => { const at = a.findIndex((value, i) => value !== b[i]); return at < 0 ? 0 : b[at] - a[at] }
  const named = (value: Some<T>) => ({ ...value, cells: value.cells.map((cell, at) => by.cols[at].value?.(value.items) ?? cell) })
  return [...found.values()].map(value => ({ value, size: size(value.items) })).sort((a, b) => Number(!a.value.key) - Number(!b.value.key) || more(a.size, b.size) || String(a.value.cells[0]).localeCompare(String(b.value.cells[0]))).map(({ value }) => named(value))
}
/** Two dimensions with more pairs than this have only those with something in them. */
const PAIRS = 6000

/** A row for each value of a dimension, or for each pair of two. What did not load is unknown, and what is not there is nothing.
 *  main: the amount that a table by two dimensions is read by. It is the first one there. */
export function rowsBy<T>(items: T[], [a, b]: By<T>[], wanted: Col<T>[], { days, gone }: Time, size: Size<T>, main = 0): Pick<Sheet<T>, 'cols' | 'rows' | 'split' | 'by'> {
  const amounts = b ? [wanted[main], ...wanted.filter((_, i) => i !== main)] : wanted
  const on = (first: string, second: string) => `${a.day ? first : ''}\n${b?.day ? second : ''}`, known = new Map<string, boolean>()
  if (a.day || b?.day) for (const date of days) { const key = on(a.day?.(date).key ?? '', b?.day?.(date).key ?? ''); known.set(key, known.get(key) || !gone.includes(date.slice(0, 7))) }
  const row = (cells: Cell[], items: T[], [first, second = '']: string[], within?: T[]): Row<T> => {
    const lost = !items.length && known.get(on(first, second)) === false
    return { items, keys: b ? [first, second] : [first], cells: [...cells, ...amounts.map(({ value }) => (lost ? null : value!(items, within)))] }
  }
  const outer = valuesOf(items, a, days, size)
  if (!b) return { by: [a.of], cols: [...a.cols, ...amounts], rows: outer.map(({ key, cells, items }) => row(cells, items, [key])) }

  // The two names come first, then whose they are. That is said once.
  const others = (cols: Col<T>[], taken: Col<T>[]) => cols.flatMap((col, at) => (at && !taken.some(({ name }) => name === col.name) ? [at] : [])), more = others(a.cols, [b.cols[0]]), most = others(b.cols, a.cols)
  const cols = [a.cols[0], b.cols[0], ...more.map(at => a.cols[at]), ...most.map(at => ({ ...b.cols[at], quiet: true })), ...amounts], names = 2 + more.length + most.length
  const inner = valuesOf([...new Set(outer.flatMap(({ items }) => items))], b, days, size), all = outer.length * inner.length <= PAIRS
  const isPossible = (first: string, second: string) => (a.day && b.day ? known.has(on(first, second)) : Boolean(a.every || b.every))
  return {
    by: [a.of, b.of], cols, split: { a: [0, ...more.map((_, i) => 2 + i)], b: [1, ...most.map((_, i) => 2 + more.length + i)], main: names },
    rows: outer.flatMap(first => {
      const own = placed(first.items, b), seconds = inner.filter(({ key }) => own.has(key) || (all && isPossible(first.key, key)))
      // A week without anything is a line of the table, too.
      return (seconds.length ? seconds : inner.slice(0, 1)).map(second => row([first.cells[0], second.cells[0], ...more.map(at => first.cells[at]), ...most.map(at => second.cells[at])], own.get(second.key)?.items ?? [], [first.key, second.key], first.items))
    })
  }
}

/** Where a week or a month is not whole, because the time begins or ends in it. Everybody knows that today is not the end of one. */
export function cuts<T>(bys: By<T>[], spans: Span[], times: Time[], today: string): string[] {
  return bys.filter(({ of }) => of === 'week' || of === 'month').flatMap(({ of, day }) => spans.flatMap(({ from, to }, side) => {
    const label = (start: string) => (of === 'week' ? rangeWords(start, shiftDay(start, 6), today) : monthTitle(start)), first = String(START[of as TimeBy](from)), last = String(START[of as TimeBy](to))
    const begins = first < from, ends = to !== today && to < (of === 'week' ? shiftDay(last, 6) : monthEnd(last.slice(0, 7))), { days, gone } = times[side], parts = new Map<string, Set<boolean>>()
    if (gone.length) for (const date of days) { const { key } = day!(date); parts.set(key, (parts.get(key) ?? new Set()).add(gone.includes(date.slice(0, 7)))) }
    return [
      ...(begins && ends && first === last ? [`Of ${label(first)} only ${rangeWords(from, to, today)} counts.`] : [...(begins ? [`Of ${label(first)} only the days from ${dayWords(from, today)} count.`] : []), ...(ends ? [`Of ${label(last)} only the days through ${dayWords(to, today)} count.`] : [])]),
      ...[...parts].filter(([, loaded]) => loaded.size > 1).map(([key]) => `A part of ${label(key)} did not load.`)
    ]
  }))
}
