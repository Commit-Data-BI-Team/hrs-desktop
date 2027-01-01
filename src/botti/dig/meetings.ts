import { SELF } from '../../ai/look/choose'
import { HOURS } from '../../ai/look/hours'
import { ahead, asked as whole, counted, meetingsFor, MEETINGS, TO_REPORT, type Meeting } from '../../ai/look/meetings'
import { given, several, total, when } from '../../ai/tables'
import { shiftDay } from '../../capForecast'
import { plural } from '../../monthModel'
import type { InsightRow } from '../../personalInsights'
import { fold } from '../../teamView'
import type { Behind, Dig, Dimension } from '../page'
import { byGroup, byHour, byName, byTime, calendar, cuts, daysOf, rowsBy, type By } from './by'
import { asWhole, behindBoth, ofMain, sideBySide } from './compare'
import { asQuery, bysOf, draft, none, titleOf, type Asked, type Draft } from './draft'
import { reaching, TITLE } from './reach'
import { amount, byKind, CUSTOMER, PERSON, shareOf, sortedOut } from './reports'
import { listed, TOTAL, wholes, type Col } from './sheet'

// The meetings of the person's own calendar: one by one, or added up by any dimension that a meeting has.

const STATES = ['Reported', 'To report', 'Past midnight', 'Later']
/** A meeting of twenty people would be longer than everything else in its table. */
const PEOPLE = 6
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
/** A meeting has a customer, but no project and no task. */
type OfMeeting = Exclude<Dimension, 'project' | 'task'>
const inCalendar = (of: '' | Dimension) => (of === 'project' || of === 'task' ? 'customer' : of)
/** The dimensions of a meeting, or in words why there is none. */
function meetingsBy(of: OfMeeting, asked: Asked, isInternal: (customer: string) => boolean | undefined): By<Meeting> | string {
  const { source: { shown }, sorted } = asked, nameOf = (customer: string) => (customer ? shown(customer) : 'No customer')
  switch (of) {
    case 'customer': return byName(of, [CUSTOMER], ({ customer }) => ({ key: fold(customer), cells: [nameOf(customer)] }))
    case 'work': return byName(of, [{ name: 'Meeting', kind: 'text', of }, CUSTOMER], ({ customer, subject }) => ({ key: `${TITLE}${fold(customer)}\u0000${fold(subject)}`, cells: [subject, nameOf(customer)] }))
    case 'person': return byName(of, [PERSON], ({ people }) => (people.length ? people : ['No names']).map(person => ({ key: person, cells: [person] })))
    case 'kind': return byKind(({ customer }) => { const internal = isInternal(customer); return internal === undefined ? 'unknown' : internal ? 'internal' : 'client' })
    case 'thread': return 'Matters are known only for reports, not for meetings.'
    case 'group': {
      if (!sorted) return 'There are no categories yet.'
      if (sorted.of === 'project' || sorted.of === 'task' || sorted.of === 'thread' || sorted.of === 'mail') return `The categories are for ${{ project: 'projects', task: 'tasks', thread: 'matters', mail: 'tasks from the mail' }[sorted.of]}, and a meeting has none.`
      return byGroup(sorted.name, sorted.groupOf, meetingsBy(sorted.of, asked, isInternal) as By<Meeting>)
    }
    case 'hour': return byHour()
    default: return byTime(of)
  }
}
const behindOf = (shown: (customer: string) => string) => ({ date, from, to, minutes, customer, subject }: Meeting): Behind[] => [{ date, from, to, minutes, customer: customer && shown(customer), project: '', task: '', comment: subject, person: '' }]

export async function calendarOf(q: Dig, asked: Asked): Promise<Draft> {
  const { source, read, sorted } = asked, { today, shown } = source, { spans, got, choice, kept, notes, none: isNone } = await meetingsFor(asQuery(q), source, read), open = q.only === 'toReport', isTwo = spans.length > 1, list = !isTwo && (q.list || (open && !q.by && !q.split))
  const { by, split, hints: left } = bysOf({ by: inCalendar(q.by), split: inCalendar(q.split) }, '', isTwo), wanted = list ? [] : [by, split], isSorted = q.groups.length > 0 || wanted.includes('group')
  let names = choice.names, meetings = kept
  const called = (of: '' | Dimension) => (of === 'work' ? 'title' : of), title = () => titleOf(open ? 'Meetings to report' : 'Meetings', list && !open ? spans.map(whole) : spans, wanted.map(called), sorted, { names, words: q.words.trim() })
  if (isNone) return none(title(), notes)

  // My month knows from its own reports which customers are internal.
  const sorts = new Map(got.flatMap(({ months }) => months).flatMap(({ rows }) => rows).map((row): [string, InsightRow['category']] => [fold(row.customer), row.category])), isInternal = (customer: string) => {
    const sort = sorts.get(fold(customer))
    return !customer ? undefined : source.internal?.(customer) ?? (sort === undefined || sort === 'unknown' ? undefined : sort === 'internal')
  }
  const bys: By<Meeting>[] = []
  for (const of of [...wanted, ...(isSorted ? ['group' as const] : [])]) if (of) {
    const found = meetingsBy(of, asked, isInternal)
    if (typeof found === 'string') return none(title(), [found, ...notes])
    bys.push(found)
  }
  const group = isSorted ? bys.pop()! : null
  if (group) {
    const out = sortedOut(q, sorted!, group, meetingsBy(sorted!.of as OfMeeting, asked, isInternal) as By<Meeting>, meetings, sorted!.of === 'work' ? 'title' : sorted!.of)
    notes.push(...out.notes)
    names = given([names, out.names.join(', ')]).join(' · ')
    if (out.none) return none(title(), notes)
    meetings = list ? out.times.map(wholes) : out.times
  }
  notes.push(...ahead(spans[0], meetings[0], today, { list, isKnown: !open && !got[0].gone.length }))

  const behind = behindOf(shown), hours = amount<Meeting>(HOURS, 'hours'), [count, toReport] = [MEETINGS, TO_REPORT].map(column => amount<Meeting>({ ...column, value: list => column.value(wholes(list)) }, 'count', column === TO_REPORT ? { from: ({ items }) => items.filter(({ state }) => state === 'To report') } : {}))
  if (list) {
    const names = new Map(meetings[0].map(({ people }) => [people.join(', '), people]))
    const cols: Col<Meeting>[] = [
      { name: 'Day', kind: 'day', cell: ({ date }) => date }, { name: 'Time', kind: 'text', cell: ({ from, to }) => `${from}–${to}` }, { name: 'Meeting', kind: 'text', cell: ({ subject }) => subject }, { ...CUSTOMER, cell: ({ customer }) => (customer ? shown(customer) : null) },
      ...(group ? [{ ...group.cols[0], cell: (meeting: Meeting) => group.places(meeting)[0].cells[0] }] : []), { name: 'State', kind: 'name', quiet: open, cell: ({ state }) => state }, hours, { name: 'People', kind: 'text', quiet: !meetings[0].some(({ people }) => people.length), cell: ({ people }) => people.join(', ') || null, words: people => several(names.get(String(people ?? '')) ?? [], PEOPLE) },
      { name: 'From', kind: 'time', quiet: true, cell: ({ from }) => minutesOf(from) }, { name: 'To', kind: 'time', quiet: true, cell: ({ to }) => minutesOf(to) }, ...calendar<Meeting>(({ date }) => date)
    ]
    return draft({ title: title(), notes, newest: true, behind, first: rows => plural(rows.length, 'meeting'), ...listed(meetings[0], cols) }, q, today)
  }
  const times = spans.map((span, i) => ({ days: daysOf(span), gone: got[i].gone })), sums = meetings.map((some, i) => counted(spans[i], some, today)), [found] = sums, [first] = bys
  const hints = [...left, ...(meetings[0].some(({ date }) => date > today && spans[0].until) ? [`What comes after today is not counted here: ask from ${shiftDay(today, 1)} for it.`] : [])]
  const reach = reaching({ ...q, people: q.people.filter(name => !SELF.test(name)) }, { days: times[0].days, got, sorted, ofMeetings: true, self: source.team?.people.find(({ id }) => id === source.team!.self)?.name })
  notes.push(...cuts(bys, spans, times, today))
  if (isTwo) {
    const two = { items: sums, main: hours, times, labels: spans.map(when) }
    return draft({ title: title(), notes, hints, reach, behind: behindBoth(behind), ...(first ? { ...sideBySide(two, first), first: () => TOTAL, newest: Boolean(first.day) } : { ...asWhole(two, [count, hours, toReport]), notes: [...notes, ofMain(two)] }) }, q, today)
  }
  if (!first) {
    const states: By<Meeting> = { of: 'kind', cols: [{ name: 'State', kind: 'name' }], places: item => [{ key: item.state, cells: [item.state], item }], every: (_, used) => STATES.filter(state => used.includes(state)).map(state => ({ key: state, cells: [state] })) }
    return draft({ title: title(), notes, hints, behind, first: () => TOTAL, ...rowsBy(found, [states], [count, hours, shareOf(found)], times[0], some => [total(some)]), by: [] }, q, today)
  }
  if (wanted.includes('person') && found.some(({ people }) => people.length > 1)) notes.push('A meeting of several people is in the row of each of them, and once in the sum.')
  const amounts = [count, hours, ...(wanted.includes('person') ? [] : [shareOf(found)]), toReport]
  return draft({ title: title(), notes, hints, reach, behind, first: () => TOTAL, newest: Boolean(first.day) && by !== 'weekday', ...rowsBy(found, bys, amounts, times[0], some => [total(some)], 1) }, q, today)
}
