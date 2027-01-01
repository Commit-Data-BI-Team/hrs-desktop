import { placeName } from '../../ai/look/choose'
import { HOURS } from '../../ai/look/hours'
import type { Line } from '../../ai/look/read'
import { timeline } from '../story'
import { calendar } from './by'
import type { Form } from './matters'
import { amount, CUSTOMER, PROJECT } from './reports'
import { TOTAL, type Col, type Row } from './sheet'

// The matters told day by day: what was done, in the order of time, and what each piece of it belongs to.

const minutesOf = (time: string) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null)

/** A row for each matter on each day, the oldest first. What says nothing has one for each customer, so the hours of a day add up. */
export const dayRows: Form = ({ source, found: { rows, all }, places, lines, thread }) => {
  const own = new Map(places.map((place, i) => [place, lines[i]])), told = timeline(rows, all, places).reverse(), times = calendar<Line>(({ date }) => date), [matter] = thread.cols, groups = thread.cols.slice(3)
  const cols: Col<Line>[] = [
    { name: 'Day', kind: 'day' }, ...times, { name: 'Began', kind: 'time', quiet: told.every(({ line }) => !line.start) }, matter, { name: 'Work', kind: 'text' }, CUSTOMER, { ...PROJECT, quiet: true }, ...groups, amount(HOURS, 'hours')
  ]
  const lineOf = new Map(told.map((entry): [Row<Line>, typeof entry] => {
    const { line: { date, start, text, customer, minutes } } = entry, items = entry.rows.map(i => own.get(i)!), [{ cells: [name, , known, ...group] }] = thread.places(items[0])
    // A matter can go on in several projects. A row names the one of its longest report.
    const project = known && placeName([...items].sort((a, b) => b.minutes - a.minutes)[0], source)
    return [{ items, keys: [], cells: [date, ...times.map(({ cell }) => cell!(items[0])), minutesOf(start), name, text, source.shown(customer), project, ...group, minutes] }, entry]
  }))
  return {
    by: [], cols, rows: [...lineOf.keys()], notes: [], first: () => TOTAL, newest: true,
    extra: some => { const entries = some.map(row => lineOf.get(row)!); return { threads: { all, ids: entries.map(({ id }) => id), lines: entries.map(({ line }) => line) } } }
  }
}
