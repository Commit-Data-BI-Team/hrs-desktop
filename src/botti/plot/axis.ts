import { shiftDay } from '../../capForecast'
import { weekday } from '../../commitments'
import { monthLong, monthShort, weekdayName } from '../../monthModel'
import { roomIn } from '../letters'
import type { Cell, Field } from '../page'
import { byOrder, dateOf, isAmount, isDate, lineText, timeText } from '../values'
import type { Look } from './plot'

// The places of an axis and the words under it. A time goes on where nothing is known, and words that would touch each other are left out.

const MANY = 800
const nextMonth = (date: string) => { const month = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)); return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}-01` }
/** The first day that is no longer in this day, week or month. */
export const after = (date: string, kind: Field['kind']) => (kind === 'month' ? nextMonth(date) : shiftDay(date, kind === 'week' ? 7 : 1))
/** Every day, week or hour between the first and the last one, in order. A week without Friday and Saturday ends on Thursday. */
export function everyPlace(field: Field, cells: Cell[]): Cell[] {
  const known = [...new Set(cells.filter(cell => cell !== null && cell !== ''))].sort((a, b) => byOrder(field, a, b)), [first] = known, last = known[known.length - 1]
  if (field.kind === 'weekday') return Array.from({ length: known.some(day => day === 5 || day === 6) ? 7 : 5 }, (_, day) => day)
  if (field.kind === 'hour') return typeof first === 'number' && typeof last === 'number' && last - first < 48 ? Array.from({ length: last - first + 1 }, (_, i) => first + i) : known
  if (!isDate(field) || known.some(cell => !dateOf(cell))) return known
  const byDate = new Map(known.map(cell => [dateOf(cell), cell])), end = dateOf(last), all: Cell[] = []
  for (let date = dateOf(first); date <= end && all.length < MANY; date = after(date, field.kind)) { all.push(byDate.get(date) ?? date); byDate.delete(date) }
  // Weeks that begin on another day, or more of them than anybody can draw.
  return byDate.size ? known : all
}

export type Tick = { at: number; text: string }
/** "Sun 13": a day where there is no room for its month. */
export const dayText = (cell: Cell) => { const date = dateOf(cell); return date ? `${weekdayName(weekday(date)).slice(0, 3)} ${Number(date.slice(8))}` : String(cell ?? '') }
/** "29 Nov", "6 Dec", "13": the month is said where it begins. */
const daily = (dates: string[], chosen: number[]): Tick[] => chosen.map((at, i) => ({ at, text: `${Number(dates[at].slice(8))}${i && dates[chosen[i - 1]].slice(0, 7) === dates[at].slice(0, 7) ? '' : ` ${monthShort(dates[at])}`}` }))
const every = (count: number, all: number[]) => all.filter((_, i) => i % count === 0)
/** One place alone: 28 Oct, Nov, Thu, 09:00. */
export function shortText(field: Field, cell: Cell): string {
  const date = isDate(field) ? dateOf(cell) : ''
  if (date) return field.kind === 'month' ? monthShort(date) : `${Number(date.slice(8))} ${monthShort(date)}`
  return field.kind === 'weekday' ? weekdayName(Number(cell)).slice(0, 3) : field.kind === 'hour' ? timeText(Number(cell) * 60) : field.kind === 'time' ? timeText(Number(cell)) : String(cell ?? '')
}
/** The words under a time, from the fullest to the shortest. The first that has room is taken. */
export function ticksOf(field: Field, cells: Cell[]): Tick[][] {
  const all = cells.map((_, i) => i), dates = cells.map(dateOf)
  if (field.kind === 'weekday') return [3, 2, 1].map(length => all.map(at => ({ at, text: weekdayName(Number(cells[at])).slice(0, length) })))
  if (field.kind === 'hour') return [1, 2, 3, 4, 6].map(step => all.filter(at => Number(cells[at]) % step === 0).map(at => ({ at, text: timeText(Number(cells[at]) * 60) })))
  if (field.kind === 'time') return [1, 2, 3, 4].map(step => every(step, all).map(at => ({ at, text: timeText(Number(cells[at])) })))
  if (isAmount(field)) {
    // Round numbers, and not more of them than anybody reads. Where hardly any of them is round, every second, third or fourth one.
    const unit = field.kind === 'hours' ? 60 : 1, most = Math.max(...cells.map(Number)), round = [1, 2, 5, 10, 20, 50, 100].map(step => all.filter(at => Number(cells[at]) % (step * unit) === 0))
    return [...round, all, ...[2, 3, 4, 6, 10].map(step => every(step, all))].filter(({ length }) => length <= 8 && length > (all.length > 3 ? 2 : 0)).map(chosen => chosen.map(at => ({ at, text: lineText(field, Number(cells[at]), most) })))
  }
  if (!isDate(field) || dates.includes('')) return [all.map(at => ({ at, text: String(cells[at] ?? '') }))]
  const year = (at: number) => dates[at].slice(0, 4), ends = [[{ at: 0, text: daily(dates, [0])[0].text }, ...(all.length > 1 ? daily(dates, [all.length - 1]) : [])]]
  if (field.kind === 'month') {
    // January says the new year, because the months around it say themselves.
    const named = (chosen: number[], name: (date: string) => string) => chosen.map((at, i) => ({ at, text: i && year(at) !== year(chosen[i - 1]) ? year(at) : name(dates[at]) }))
    return [named(all, monthLong), named(all, monthShort), ...[2, 3, 6].map(step => named(every(step, all), monthShort))]
  }
  // A week belongs to the month in which it ends.
  const month = (at: number) => (field.kind === 'week' ? shiftDay(dates[at], 6) : dates[at]).slice(0, 7), months = all.filter(at => (at ? month(at) !== month(at - 1) : field.kind === 'week' || Number(dates[at].slice(8)) < 20))
  const monthly = [1, 2, 3].map(step => every(step, months).map(at => ({ at, text: monthShort(month(at)) }))).filter(ticks => ticks.length > 1)
  if (field.kind === 'week') return [daily(dates, all), ...(all.length < 8 ? [daily(dates, every(2, all))] : []), ...monthly, ...ends]
  const sundays = all.filter(at => weekday(dates[at]) === 0)
  return [
    ...(all.length < 8 ? [all.map(at => ({ at, text: dayText(dates[at]) })), all.map(at => ({ at, text: weekdayName(weekday(dates[at])).slice(0, 3) }))] : []),
    ...(all.length < 16 ? [daily(dates, all)] : []), ...(sundays.length > 1 && all.length < 70 ? [daily(dates, [...new Set([0, ...sundays])]), daily(dates, sundays)] : []), ...monthly, ...ends
  ]
}

/** A word on an axis: its middle, where it begins and how wide it is. */
export type Spread = { at: number; text: string; x: number; wide: number }
const GAP = 7
/** "1 Dec" and a "6" that is the next Sunday must not be read as one. */
const apart = (word: string, last: string) => (/^\d+$/.test(word) && !/^\d+$/.test(last) ? 6 : 0)
/** The first of these rows of words in which none touches another. Those at the ends are moved inside. begins: a word begins at its place instead of standing under it. */
export function spread(rows: Tick[][], place: (at: number) => number, from: number, to: number, look: Look, begins = false, gap = GAP): Spread[] {
  for (const row of rows) {
    const words = row.map(({ at, text }) => { const wide = roomIn(look)(text, look.small); return { at, text, wide, x: Math.min(to - wide, Math.max(from, place(at) - (begins ? 0 : wide / 2))) } })
    if (words.length && words.every((word, i) => word.wide <= to - from && (!i || word.x >= words[i - 1].x + words[i - 1].wide + gap + apart(word.text, words[i - 1].text)))) return words
  }
  return []
}
/** Texts in a row or in a column that stand as near to their places as they can without touching each other. at: the middle, long: how much room it takes. null: some would be further away than most. */
export function settle(wanted: { at: number; long: number }[], from: number, to: number, most: number): number[] | null {
  const order = wanted.map((one, i) => ({ ...one, i, now: one.at })).sort((a, b) => a.at - b.at)
  order.forEach((one, i) => { const last = order[i - 1]; one.now = Math.max(one.now, from + one.long / 2, last ? last.now + (last.long + one.long) / 2 : -Infinity) })
  for (let i = order.length - 1; i >= 0; i--) { const one = order[i], next = order[i + 1]; one.now = Math.min(one.now, to - one.long / 2, next ? next.now - (next.long + one.long) / 2 : Infinity) }
  if (order.some(({ at, now }) => Math.abs(at - now) > most) || (order[0] && order[0].now < from + order[0].long / 2 - 0.5)) return null
  return wanted.map((_, i) => order.find(one => one.i === i)!.now)
}
