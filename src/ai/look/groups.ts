import { weekday } from '../../commitments'
import { weekdayName } from '../../monthModel'
import type { Query, Table } from '../contract'
import { against, isPeriod, periodName, periodOf, periods, total, when, type Column, type Group, type Span } from '../tables'

// What is added up together, for reports, days and meetings alike.

export type By = Exclude<Query['by'], ''>
export const HEADS: Record<By, string[]> = {
  customer: ['Customer'], project: ['Project'], task: ['Task', 'Project'], person: ['Person'], day: ['Day'], week: ['Week'], month: ['Month'], weekday: ['Weekday']
}
export const inTime = (by: string) => isPeriod(by) || by === 'weekday'
/** The groups by their key: in the order of time, or as they come. A week or a month without anything is there, too, but not one that did not load. */
export function grouped<T extends { date: string }>(by: By, items: T[], span: Span, gone: string[], today: string, name: (item: T) => { key: string; cells: string[] }) {
  const groups = new Map<string, Group<T>>()
  if (isPeriod(by)) for (const [key, part] of periods(by, span, gone)) groups.set(key, { cells: [periodName(by, part, today)], items: [] })
  if (by === 'weekday') for (let day = 0; day < 7; day += 1) groups.set(String(day), { cells: [weekdayName(day)], items: [] })
  for (const item of items) {
    const { key, cells } = isPeriod(by) ? { key: periodOf(by, item.date), cells: [] } : by === 'weekday' ? { key: String(weekday(item.date)), cells: [] } : name(item)
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { cells, items: [item] })
  }
  return groups
}
/** Groups in time stay in their order, without empty days. The others begin with the most hours. */
export function inOrder<T extends { minutes: number }>(by: By, groups: Group<T>[]) {
  if (inTime(by)) return groups.filter(({ items }) => items.length || by === 'week' || by === 'month')
  return groups.sort((a, b) => total(b.items) - total(a.items) || a.cells[0].localeCompare(b.cells[0]))
}

export const comparedHead = (first: string[], spans: Span[]) => [...first, ...spans.map(when), 'Difference', 'Percent']
/** Two times as a whole, a row for each number. A time that did not load in full is not compared. */
export const measured = <T>(title: string, notes: string[], spans: Span[], columns: Column<T>[], items: T[][], whole: boolean[]): Table => ({
  title, notes, head: comparedHead([''], spans), total: [],
  rows: columns.map(({ head, value, text }) => [head, ...against(whole[0] ? value(items[0]) : null, whole[1] ? value(items[1]) : null, number => text(number, number))])
})
