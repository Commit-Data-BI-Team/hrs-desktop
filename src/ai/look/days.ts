import { dayWords } from '../../allocationDates'
import { shiftDay } from '../../capForecast'
import { clock } from '../../clock'
import { monthShort, plural } from '../../monthModel'
import type { Query, Table } from '../contract'
import type { LookSource } from '../look'
import { isPeriod, nothing, spansOf, tabulate, titled, total, type Column, type Group, type Span } from '../tables'
import { persons } from './choose'
import { grouped, HEADS, measured } from './groups'
import { isLost, present, type Day, type Got, type Reader } from './read'

// The days of the person or of colleagues against their target.

export const WORKDAYS: Column<Day> = { head: 'Workdays', value: list => list.filter(day => day.target > 0).length, text: String }
export const COUNT: Column<Day> = { head: 'Days', value: list => list.length, text: String }
export const NO_REPORT: Column<Day> = { head: 'Days missing', value: list => list.filter(day => day.state === 'missing').length, text: String }
export const SHORT: Column<Day> = { head: 'Days short', value: list => list.filter(day => day.state === 'short').length, text: String }
export const TARGET: Column<Day> = { head: 'Target', value: list => list.reduce((sum, day) => sum + day.target, 0), text: clock }
export const REPORTED: Column<Day> = { head: 'Reported', value: total, text: clock }
/** Of a day that is not over nobody knows it yet. */
export const MISSING: Column<Day> = { head: 'Missing', text: clock, value: list => (list.length && list.every(day => day.missing === null) ? null : list.reduce((sum, day) => sum + (day.missing ?? 0), 0)) }
export const OVER: Column<Day> = { head: 'Over', value: list => list.reduce((sum, day) => sum + Math.max(0, day.minutes - day.target), 0), text: clock }
export type Only = '' | 'missing' | 'short' | 'gaps' | 'over' | 'off'
export const ONLY: Record<Only, { title: string; test: (day: Day) => boolean; columns: Column<Day>[] }> = {
  '': { title: 'Days', test: day => day.target > 0 || day.reported, columns: [TARGET, REPORTED, MISSING] },
  missing: { title: 'Days without a report', test: day => day.state === 'missing', columns: [TARGET, REPORTED, MISSING] },
  short: { title: 'Days with too few hours', test: day => day.state === 'short', columns: [TARGET, REPORTED, MISSING] },
  gaps: { title: 'Days that miss hours', test: day => day.state !== '', columns: [TARGET, REPORTED, MISSING] },
  over: { title: 'Days over the target', test: day => day.minutes > day.target, columns: [TARGET, REPORTED, OVER] },
  off: { title: 'Days off', test: day => !day.target, columns: [REPORTED] }
}
/** 13, 17 Dec, 3 Jan */
export const shortDates = (list: Day[]) => list.map(({ date }, i) => `${Number(date.slice(8))}${list[i + 1]?.date.slice(0, 7) === date.slice(0, 7) ? '' : ` ${monthShort(date)}`}`).join(', ')

/** What a question about days is about. days: all of each of its times. none: there is nothing to show, and the notes say why. */
export type WholeDays = { only: Only; spans: Span[]; who: ReturnType<typeof persons>; got: (Got & { days: Day[] })[]; days: Day[][]; notes: string[]; none: boolean }
export async function daysFor(q: Query, team: boolean, narrowed: boolean, source: LookSource, read: Reader): Promise<WholeDays> {
  const { today } = source, only = q.only as Only, spans = spansOf(q, today, team), who = persons(q, team ? source.team : null)
  if (who.none) return { only, spans, who, got: [], days: [], notes: who.notes, none: true }
  const got = await Promise.all(spans.map(span => (team ? read.teamDays(span, who.people) : read.ownDays(span)))), here = present(got), days = got.map(({ days: all }) => all.filter(here))
  const notes = [...who.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost), ...(narrowed ? ['These are whole days, whatever the customer.'] : [])]
  if (isLost(spans, got, team ? who.people : null)) return { only, spans, who, got, days, notes, none: true }
  if (spans.length < 2) {
    if (only !== 'over' && only !== 'off') notes.push(...besides(only, got[0].days, today))
    if (spans[0].until && !team && !only) notes.push(...(await toCome(spans[0], read, today)))
  }
  return { only, spans, who, got, days, notes, none: false }
}

export async function days(q: Query, team: boolean, narrowed: boolean, source: LookSource, read: Reader): Promise<Table> {
  const { today } = source, { only, spans, who, got, days: all, notes, none } = await daysFor(q, team, narrowed, source, read), { title: what, test, columns } = ONLY[only], found = all.map(list => list.filter(test))
  const by = q.by === 'week' || q.by === 'month' || q.by === 'weekday' ? q.by : team && q.by !== 'day' && !q.list ? 'person' : ''
  const title = titled(what, spans, { by: spans.length > 1 ? '' : by, names: who.names || (team ? 'the team' : '') })
  if (none) return nothing(title, notes)
  if (spans.length > 1) return measured(title, notes, spans, only ? [COUNT, ...columns] : [WORKDAYS, ...columns, NO_REPORT], found, got.map(({ gone }) => !gone.length))

  const [span] = spans, list = found[0].sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person))
  if (by) {
    const groups = [...grouped(by, list, span, got[0].gone, today, ({ person }) => ({ key: person, cells: [person] })).values()].filter(({ items }) => items.length || isPeriod(by))
    const dated = by === 'person' && only !== '', most = (group: Group<Day>) => (dated ? group.items.length : 0)
    if (by === 'person') groups.sort((a, b) => most(b) - most(a) || a.cells[0].localeCompare(b.cells[0]))
    return tabulate<Day>({
      title, notes, newest: isPeriod(by), heads: [...HEADS[by], ...(dated ? ['Dates'] : [])], columns: [only ? COUNT : WORKDAYS, ...columns],
      groups: dated ? groups.map(({ cells, items }) => ({ cells: [...cells, shortDates(items)], items })) : groups
    })
  }
  const work = list.filter(day => day.target > 0).length, extra = list.length - work
  return tabulate<Day>({
    title, notes, columns, newest: true, heads: ['Day', ...(team ? ['Person'] : []), ...(only === 'off' ? ['Kind'] : [])],
    first: only ? plural(list.length, 'day') : `${plural(work, 'workday')}${extra ? `, ${plural(extra, 'day')} off` : ''}`,
    groups: list.map(day => ({ items: [day], cells: [dayWords(day.date, today), ...(team ? [day.person] : []), ...(only === 'off' ? [day.off] : [])] }))
  })
}
/** What the list leaves out although somebody could take it for all that is missing. */
function besides(only: Only, all: Day[], today: string) {
  const other = only === 'missing' ? 'short' : only === 'short' ? 'missing' : null, left = other ? all.filter(ONLY[other].test) : []
  return [
    ...(left.length ? [`Besides, ${plural(left.length, 'day')} ${other === 'short' ? 'with too few hours' : 'without a report'}: ${clock(MISSING.value(left) ?? 0)} missing.`] : []),
    ...(all.some(day => day.date === today && day.target > day.minutes) ? ['Today is not over, so it is not missing.'] : [])
  ]
}
async function toCome({ to, until }: Span, read: Reader, today: string) {
  const { days: ahead } = await read.ownDays({ from: shiftDay(to, 1), to: until, until: '', notes: [] }), work = ahead.filter(day => day.target > 0), later = total(ahead)
  return [
    ...(work.length ? [`Still to come through ${dayWords(until, today)}: ${plural(work.length, 'workday')}, ${clock(total(work.map(day => ({ minutes: day.target }))))}.`] : []),
    ...(later ? [`${clock(later)} more reported for later days.`] : [])
  ]
}
