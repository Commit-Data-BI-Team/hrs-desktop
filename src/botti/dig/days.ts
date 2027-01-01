import { COUNT, daysFor, MISSING, NO_REPORT, ONLY, OVER, REPORTED, SHORT, shortDates, TARGET, WORKDAYS } from '../../ai/look/days'
import type { Day } from '../../ai/look/read'
import { total, when } from '../../ai/tables'
import { plural } from '../../monthModel'
import type { Behind, Dig, Dimension } from '../page'
import { byName, byTime, calendar, cuts, daysOf, rowsBy, type By } from './by'
import { asWhole, ofMain, sideBySide } from './compare'
import { asQuery, bysOf, draft, none, titleOf, type Asked, type Draft } from './draft'
import { reaching } from './reach'
import { amount, behindOf, PERSON } from './reports'
import { listed, TOTAL, type Col } from './sheet'

// Whole days against their target, of the person or of colleagues: one by one, or added up by a time or by who they are of.

/** What a whole day can be added up by. It has no customer. */
export const OF_DAYS: ('' | Dimension)[] = ['', 'person', 'day', 'week', 'month', 'weekday']
const daysBy = (of: Dimension): By<Day> => (of === 'person' ? byName(of, [PERSON], ({ person }) => ({ key: person, cells: [person] })) : byTime(of as Parameters<typeof byTime>[0]))
const oneMore = (day: Day) => day.off === 'Holiday' || day.off === 'Day off'

export async function wholeDaysOf(q: Dig, team: boolean, narrowed: boolean, asked: Asked): Promise<Draft> {
  const { source, read } = asked, { today } = source, { only, spans, who, got, days: all, notes, none: isNone } = await daysFor(asQuery(q), team, narrowed, source, read), isTwo = spans.length > 1
  const { by, split, ...dims } = bysOf(q, team && !q.list && !isTwo ? 'person' : isTwo ? '' : 'day', isTwo), isList = by === 'day' && !split && !isTwo, bys = [by, split].flatMap(of => (of ? [daysBy(of)] : []))
  const title = titleOf(ONLY[only].title, spans, isList ? [] : [by, split], null, { names: who.names || (team ? 'the team' : '') })
  if (isNone) return none(title, notes)

  // A holiday is a day of the time, too, and says why nothing was reported.
  const days = all.map(list => list.filter(day => ONLY[only].test(day) || (!only && oneMore(day)))), times = spans.map((span, i) => ({ days: daysOf(span), gone: got[i].gone })), target = amount(TARGET, 'hours'), reported = amount(REPORTED, 'hours')
  const missing = amount(only === 'over' ? OVER : MISSING, 'hours'), parts = only === 'off' ? [reported] : [target, reported, missing], main = only && only !== 'off' ? missing : reported, sums = only ? [amount(COUNT, 'count'), ...parts] : [amount(WORKDAYS, 'count'), ...parts, amount(NO_REPORT, 'count'), amount(SHORT, 'count')]
  // The months are here already, so what was reported on a day costs nothing. Two times can share days.
  const reports = new Map<string, Behind[]>(), behind = behindOf(source)
  if (!team) for (const span of spans) {
    const lines = (await read.own(span)).lines.filter(({ date }) => !reports.has(date))
    for (const line of lines) reports.set(line.date, [...(reports.get(line.date) ?? []), ...behind(line)])
  }
  const ofDay = ({ date }: Day) => reports.get(date) ?? [], reach = reaching(q, { days: times[0].days, got, people: who.people.map(({ name }) => name) })
  if (isTwo) {
    const two = { items: days, main, times, labels: spans.map(when) }
    notes.push(...(bys.length ? cuts(bys, spans, times, today) : [ofMain(two)]))
    return draft({ title, notes, ...dims, reach, behind: team ? undefined : ({ item }) => ofDay(item), ...(bys.length ? { ...sideBySide(two, bys[0]), first: () => TOTAL, newest: Boolean(bys[0].day) } : asWhole(two, sums)) }, q, today)
  }

  const list = days[0].sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person)), common = { title, reach, behind: team ? undefined : ofDay }
  if (isList) {
    const stateOf = ({ date, state, off, target, minutes }: Day) => state || (!target ? (off === 'Holiday' ? 'holiday' : 'off') : date >= today && minutes < target ? 'later' : '')
    const cols: Col<Day>[] = [
      { name: 'Day', kind: 'day', cell: ({ date }) => date }, ...(team ? [{ ...PERSON, cell: ({ person }: Day) => person }] : []), ...parts,
      { name: 'State', kind: 'name', quiet: !list.some(stateOf), cell: stateOf }, ...calendar<Day>(({ date }) => date)
    ]
    const made = listed(list, cols), keys: Dimension[] = team ? ['day', 'person'] : ['day'], count = (work: number, off: number) => `${plural(work, 'workday')}${off ? `, ${plural(off, 'day')} off` : ''}`
    return draft({
      ...common, ...made, notes, newest: true, by: keys, rows: made.rows.map(row => ({ ...row, keys: [row.items[0].date, row.items[0].person].slice(0, keys.length) })),
      first: rows => { const work = rows.filter(({ items: [day] }) => day.target > 0).length; return only ? plural(rows.length, 'day') : count(work, rows.length - work) }
    }, q, today)
  }
  // The dates say it at once, as long as they are one person's.
  const dated: Col<Day>[] = by === 'person' && !split && only ? [{ name: 'Dates', kind: 'text', value: days => shortDates(days) }] : [], amounts = [...dated, ...sums]
  const made = rowsBy(list, bys, amounts, times[0], some => (only ? [some.length, total(some)] : [0]), amounts.indexOf(main))
  return draft({ ...common, ...made, notes: [...notes, ...cuts(bys, spans, times, today)], newest: Boolean(bys[0].day) && by !== 'weekday', first: () => TOTAL }, q, today)
}
