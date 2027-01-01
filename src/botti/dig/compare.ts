import { NONE } from '../../ai/tables'
import { sameReports } from '../behind'
import type { Behind, Cell } from '../page'
import { rowsBy, type By, type Time } from './by'
import { partOf, pieceIn, signed, type Col, type Row, type Sheet } from './sheet'

// Two times side by side: each customer with itself, and the first week with the first week.

/** An item of one of the two times. */
export type Sided<T> = { side: number; item: T }
const minus = (now: Cell, then: Cell) => (typeof now === 'number' && typeof then === 'number' ? now - then : null)
const percent = (now: Cell, then: Cell) => (typeof now === 'number' && typeof then === 'number' && then > 0 ? ((now - then) * 100) / then : null)
/** What was nothing before is not so many percent more. */
const percentWords = (value: Cell, now: Cell, then: Cell) => (value !== null ? signed({ name: '', kind: 'percent' })(value) : Number(now) > 0 && then === 0 ? 'new' : NONE)

/** Those of one time. */
const ofSide = <T>(side: number) => ({ items }: { items: Sided<T>[] }) => items.filter(one => one.side === side)

type Two<T> = { items: T[][]; /** What is compared. */ main: Col<T>; times: Time[]; /** The two times in words. */ labels: string[] }
/** A time that did not load in full is not compared. */
const isWhole = ({ gone }: Time) => !gone.length

export function sideBySide<T>({ items, main, times, labels }: Two<T>, by: By<T>): Pick<Sheet<Sided<T>>, 'cols' | 'rows' | 'by'> {
  const of = (some: Sided<T>[], side: number) => some.filter(one => one.side === side).map(({ item }) => item), value = (side: number) => (some: Sided<T>[]) => (isWhole(times[side]) ? main.value!(of(some, side)) : null)
  // Days, weeks and months are compared by their place in the time.
  const steps = by.day && by.of !== 'weekday' ? times.map(({ days }) => [...new Map(days.map(date => { const { key, cells: [start] } = by.day!(date); return [key, start] }))]) : null, [name] = by.cols
  const places = (one: Sided<T>) => by.places(one.item).map(({ key, cells, item: part }) => {
    const at = steps?.[one.side].findIndex(([step]) => step === key) ?? 0
    return { key: steps ? String(at) : key, cells: steps ? steps.map(all => all[at]?.[1] ?? null) : cells, item: part === one.item ? one : partOf(one, { side: one.side, item: part }, pieceIn(part as object)) }
  })
  const cols: Col<Sided<T>>[] = steps ? [{ name: name.name, kind: name.kind }, { name: 'Compared with', kind: name.kind }] : by.cols.map(({ value, name, kind, of, quiet, words }) => ({ name, kind, of, quiet, words, value: value && (some => value(some.map(({ item }) => item))) })), first = cols.length
  const every = !steps ? by.every : (_: string[], used: string[]) => Array.from({ length: Math.max(...steps.map(all => all.length)) }, (_, i) => ({ key: String(i), cells: steps.map(all => all[i]?.[1] ?? null) })).filter(({ key }) => by.of !== 'day' || used.includes(key))
  const amounts: Col<Sided<T>>[] = [
    ...labels.map((name, side) => ({ name, kind: main.kind, value: value(side), from: ofSide<T>(side) })),
    { name: 'Difference', kind: main.kind, value: some => minus(value(0)(some), value(1)(some)), words: signed(main) },
    { name: 'Percent', kind: 'percent', adds: false, value: some => percent(value(0)(some), value(1)(some)), words: (value, row) => percentWords(value, row[first], row[first + 1]) }
  ]
  const made = rowsBy(items.flatMap((list, side) => list.map(item => ({ side, item }))), [{ of: by.of, cols, places, every }], amounts, { days: [], gone: [] }, some => [0, 1].map(side => Number(main.value!(of(some, side)) ?? 0)))
  // A fourth week that one of the times does not have is not a week without hours.
  const placed = ({ cells, ...row }: (typeof made.rows)[number]) => { const [now, then] = [0, 1].map(side => (cells[side] === null ? null : cells[first + side])); return { ...row, keys: [String(cells[0] ?? '')], cells: [...cells.slice(0, first), now, then, minus(now, then), percent(now, then)] } }
  return { by: made.by, cols: made.cols, rows: steps ? made.rows.map(placed) : made.rows }
}

/** The reports of an item. A day that both times have has the same ones in both of them, and nobody wants to see them twice. */
export function behindBoth<T>(behind: (item: T) => Behind[]) {
  const same = sameReports()
  return ({ side, item }: Sided<T>) => behind(item).map(report => same(side, report))
}

/** What the difference is of, when there are several numbers. */
export const ofMain = <T>({ main }: Pick<Two<T>, 'main'>) => `Difference and Percent are of ${main.name}.`
/** Both times as a whole: a row for each of them, and how much more or less the main number is. */
export function asWhole<T>({ items, main, times, labels }: Two<T>, all: Col<T>[]): Pick<Sheet<Sided<T>>, 'cols' | 'rows' | 'by'> {
  const [now, then] = items.map((list, side) => (isWhole(times[side]) ? main.value!(list) : null)), of = (col: Col<T>, side: number) => (isWhole(times[side]) ? col.value!(items[side]) : null)
  const sides = items.map((list, side) => list.map((item): Sided<T> => ({ side, item }))), both = { from: ({ items }: Row<Sided<T>>) => (items === sides[0] ? sides.flat() : []) }
  return {
    by: [], cols: [
      { name: 'Time', kind: 'name' }, ...all.map(({ name, kind, unit, adds, from }): Col<Sided<T>> => ({ name, kind, unit, adds, ...(from ? { from: ({ items }) => items.filter(({ item }) => from({ items: [item], keys: [], cells: [] }).length) } : {}) })),
      { name: 'Difference', kind: main.kind, ...both, words: (value, [label]) => (label === labels[0] ? signed(main)(value) : '') }, { name: 'Percent', kind: 'percent', adds: false, ...both, words: (value, [label]) => (label === labels[0] ? percentWords(value, now, then) : '') }
    ],
    rows: labels.map((label, side) => ({ keys: [], items: sides[side], cells: [label, ...all.map(col => of(col, side)), side ? null : minus(now, then), side ? null : percent(now, then)] }))
  }
}
