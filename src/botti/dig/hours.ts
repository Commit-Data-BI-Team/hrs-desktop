import { MISSING, SHORT } from '../../ai/look/days'
import { DAYS, DAYS_MISSING, gapsOf, HOURS, inTimeOrder, meetingNote, PEOPLE, PER_DAY, REPORTS, reportsFor, workdayNotes, type Reports } from '../../ai/look/hours'
import { keyOf, placeName } from '../../ai/look/choose'
import { present, timedLines, type Day, type Line } from '../../ai/look/read'
import { given, quoted, several, total, when, type Column } from '../../ai/tables'
import { dayWords } from '../../allocationDates'
import { monthsBetween } from '../../capForecast'
import { clock } from '../../clock'
import { monthTitle, plural } from '../../monthModel'
import type { Dig, Dimension } from '../page'
import { byName, calendar, cuts, daysOf, rowsBy, type By } from './by'
import { asWhole, behindBoth, ofMain, sideBySide } from './compare'
import { asQuery, bysOf, draft, none, titleOf, type Asked, type Draft } from './draft'
import { reaching } from './reach'
import { amount, behindOf, CUSTOMER, ENDS, firstDay, matterOf, PERSON, PROJECT, reportsBy, shareOf, sortedOut, TASK, withGroup, type Known } from './reports'
import { brief, listed, TOTAL, wholes, type Col, type Reach, type Sheet } from './sheet'
import { sortedIn } from './sort'

// Hours that were reported, by the person or by colleagues: by one dimension or two, for one time or two, or report by report.

/** So many pieces of work are read to sort them. */
const WORK = 250
/** The times of each day are a request of their own. A list has them for two weeks, and for a month when the question is about them. */
const LISTED = 14, TIMED = 31, OF_TIMES = /\[\s*(?:from|to|time)\s*\]/i
const isOfTimes = ({ by, split, calc, where = [] }: Dig) => by === 'hour' || split === 'hour' || [...calc.map(({ how }) => how), ...where.map(({ field }) => `[${field}]`)].some(text => OF_TIMES.test(text))
const hours = amount<Line>(HOURS, 'hours'), reports = amount<Line>({ ...REPORTS, value: lines => REPORTS.value(wholes(lines)) }, 'count'), days = amount(DAYS, 'count'), perDay = amount(PER_DAY, 'hours', { adds: false })
/** The days of each person: of several people they are added up, so that hours by them are the day of one person. */
const personDays = amount<Line>({ ...DAYS, value: lines => new Set(lines.flatMap(({ kind, person, date }) => (kind === 'missing' ? [] : [`${person}\n${date}`]))).size }, 'count')
/** How many different customers, projects and tasks there are in a week or for a person. An engine does not count. */
const LEVELS = ['customer', 'project', 'task'] as const, WITHIN: Dimension[] = ['work', 'thread', 'task', 'project', 'customer']
const different = (of: Dimension): Col<Line>[] => LEVELS.filter(level => !WITHIN.includes(of) || WITHIN.indexOf(level) < WITHIN.indexOf(of)).map(level =>
  ({ ...amount<Line>({ head: `${level[0].toUpperCase()}${level.slice(1)}s`, value: lines => new Set(lines.flatMap(line => (line.kind ? [] : [keyOf[level](line)]))).size, text: String }, 'count'), quiet: true }))
const minutesOf = (time: string) => (time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null)

export async function hoursOf(q: Dig, team: boolean, asked: Asked, said: string[] = []): Promise<Draft> {
  const about = await reportsFor(asQuery(q), team, asked.source, asked.read), { spans, choice, words, notes } = about, isTwo = spans.length > 1, list = q.list && !isTwo
  const { by, split, ...dims } = bysOf(q, choice.several ? choice.kind : team ? 'person' : choice.narrowed || isTwo ? '' : 'kind', isTwo), wanted: ('' | Dimension)[] = list ? [] : [by, split]
  const what = `${team ? 'Team ' : ''}${list ? 'reports' : 'hours'}`.replace(/^./, letter => letter.toUpperCase()), isSorted = q.groups.length > 0 || by === 'group' || split === 'group'
  let { lines } = about, names = about.names
  const title = () => titleOf(what, spans, q.by || q.split || by !== 'kind' ? wanted : [], asked.sorted, { names, words })
  notes.push(...said)
  if (about.none) return none(title(), notes)

  // Matters and times are read only when somebody asks for them.
  const needs = (of: Dimension) => wanted.includes(of) || (isSorted && asked.sorted?.of === of), matters = needs('thread') && !team ? await asked.matters(spans) : undefined, sorted = matters ? sortedIn(asked.sorted, matters, asked.source) : asked.sorted
  const ofTimes = needs('hour') || (list && isOfTimes(q)), alone = (matters?.lost ?? []).filter(month => spans.some(({ from, to }, i) => monthsBetween(from, to).includes(month) && !about.got[i].gone.includes(month))).map(monthTitle)
  // Its reports are here, and seem to belong to nothing.
  if (alone.length) notes.push(`The matters of ${several(alone, 12)} did not load.`)
  const unknown = alone.map(month => `the matters of ${month}`)
  if ((list || ofTimes) && !team) lines = await Promise.all(lines.map(time => timedLines(time, asked.read, ofTimes ? TIMED : LISTED, ofTimes)))
  if (needs('hour')) {
    const timed = lines.map(time => time.filter(({ from, to }) => from && to)), without = total(lines.flat()) - total(timed.flat()), first = firstDay(timed.flat())
    if (without) {
      notes.push(`The times of ${clock(without)} are not known, so they are not here.${first ? ` The first day with times is ${dayWords(first, asked.source.today)}.` : ''}`)
      unknown.push(`${clock(without)} without a time`)
    }
    if (!first) return none(title(), notes)
    lines = timed
  } else if (ofTimes) {
    const without = lines[0].filter(({ kind, from }) => !kind && !from).length
    if (without) notes.push(`The times of ${plural(without, 'report')} are not known.`)
  }
  // An engine that wants to draw them has to know how it gets them.
  const isLong = list && !team && !ofTimes && new Set(lines[0].flatMap(({ date, kind, from }) => (kind || from ? [] : [date]))).size > LISTED, hints = isLong ? [`The times are not here, because these are more than ${LISTED} days. With by hour a list has those of the last ${TIMED} days.`] : dims.hints
  const known: Known = { ...asked, sorted, team, matter: matters ? matterOf(lines, matters) : team ? 'Matters are known only for your own reports.' : matters === null ? 'The matters did not load.' : 'Matters are not known here.' }
  let group: By<Line> | undefined
  if (isSorted) {
    const found = reportsBy('group', known)
    if (typeof found === 'string') return none(title(), [found, ...notes])
    const work = lines.map(time => time.filter(({ kind }) => !kind)), { notes: unsorted, names: only, ...out } = sortedOut(q, sorted!, found, reportsBy(sorted!.of as Dimension, known) as By<Line>, work)
    notes.push(...unsorted)
    names = given([names, only.join(', ')]).join(' · ')
    if (out.none) return none(title(), notes)
    // A list has whole reports, also when only some of its hours are asked for.
    if (q.groups.length) lines = list ? out.times.map(wholes) : out.times
    group = found
  }
  if (list) return listOf(q, { ...about, lines }, title(), group, team, asked, hints)

  const bys: By<Line>[] = []
  for (const of of wanted) if (of) {
    const found = reportsBy(of, known)
    if (typeof found === 'string') return none(title(), [found, ...notes])
    bys.push(split ? found : withGroup(found, sorted))
  }
  // A day without any length of work is a day of the month, but of no customer.
  const whole = !split && (!by || by === 'person' || bys[0].every), counts = whole ? lines : lines.map(time => time.filter(({ kind }) => !kind))
  const reach = reaching(q, {
    days: daysOf(spans[0]), got: about.got, without: unknown, named: choice.kind, sorted, threads: ['', ...(matters?.all.threads ?? []).map(({ id }) => id)], people: team ? about.who.people.map(({ name }) => name) : undefined
  })
  const kept = { ...about, lines: counts, reach }
  return isTwo ? twoOf(q, kept, title(), bys, team, asked, hints) : sumsOf(q, kept, title(), bys, team, asked)
}

function listOf(q: Dig, { lines: [lines], notes }: Reports, title: string, group: By<Line> | undefined, team: boolean, { source }: Asked, hints: string[]): Draft {
  const rows = lines.filter(({ kind }) => !kind).sort(inTimeOrder), timed = rows.some(({ from }) => from)
  const cols: Col<Line>[] = [
    { name: 'Day', kind: 'day', cell: ({ date }) => date }, { name: 'Time', kind: 'text', cell: ({ from, to }) => (from ? `${from}–${to}` : null) }, { ...PERSON, cell: ({ person }) => person }, { ...PROJECT, cell: line => placeName(line, source) }, { ...TASK, cell: ({ task }) => task },
    { name: 'Comment', kind: 'text', cell: ({ comment }) => comment, words: text => brief(text, 160) }, ...(group ? [{ ...group.cols[0], cell: (line: Line) => group.places(line)[0].cells[0] }] : []), hours,
    { ...CUSTOMER, quiet: true, cell: ({ customer }) => source.shown(customer) }, { name: 'From', kind: 'time', quiet: true, cell: ({ from }) => minutesOf(from) }, { name: 'To', kind: 'time', quiet: true, cell: ({ to }) => minutesOf(to) }, ...calendar<Line>(({ date }) => date)
  ]
  const left = [...(timed ? [] : ['Time', 'From', 'To']), ...(team ? [] : ['Person'])]
  return draft({ title, notes, hints, newest: true, behind: behindOf(source), first: rows => plural(rows.length, 'report'), ...listed(rows, cols.filter(({ name }) => !left.includes(name))) }, q, source.today)
}

function twoOf(q: Dig, { spans, got, choice, lines, notes, reach }: Reports & { reach: Reach }, title: string, [by]: By<Line>[], team: boolean, { source }: Asked, hints: string[]): Draft {
  const { today } = source, times = spans.map((span, i) => ({ days: daysOf(span), gone: got[i].gone })), two = { items: lines, main: hours, times, labels: spans.map(when) }
  if (by) notes.push(...cuts([by], spans, times, today))
  if (!team && times.every(({ gone }) => !gone.length)) notes.push(...workdayNotes(spans, got.map(({ months }) => months), choice.fits, today))
  return draft({ title, notes, hints, reach, behind: behindBoth(behindOf(source)), ...(by ? { ...sideBySide(two, by), first: () => TOTAL, newest: Boolean(by.day) } : { ...asWhole(two, [hours, reports, days, perDay]), notes: [...notes, ofMain(two)] }) }, q, today)
}

async function sumsOf(q: Dig, { spans: [span], who, got: [got], choice, words, lines: [lines], notes, reach }: Reports & { reach: Reach }, title: string, bys: By<Line>[], team: boolean, { source, read }: Asked): Promise<Draft> {
  const { today } = source, time = { days: daysOf(span), gone: got.gone }, [first, second] = bys, by = first?.of, inTime = bys.some(({ every }) => every), hasShare = !(team && by === 'person' && who.names)
  // What was asked for by its name is a part of all hours of that time. Inside another grouping it is all there is.
  const isPart = !second && ((choice.narrowed && (!q.by || q.by === choice.kind)) || (q.groups.length > 0 && by === 'group')), share = isPart ? shareOf(got.lines, 'Of all hours') : shareOf(lines), ends = inTime ? [] : ENDS
  notes.push(...cuts(bys, [span], [time], today))
  const make = (amounts: Col<Line>[], more: Partial<Sheet<Line>> = {}, items = lines, dims = bys) =>
    draft({ title, notes, reach, newest: Boolean(dims[0].day) && by !== 'weekday', behind: behindOf(source), first: () => TOTAL, ...rowsBy(items, dims, amounts, time, some => [total(some)]), ...more }, q, today)

  if (!first) {
    const named = choice.kind ? { customer: CUSTOMER, project: PROJECT, task: TASK }[choice.kind] : { name: 'Comment', kind: 'text' as const }
    // All of it is one row, whatever is in it, so it is none of them.
    return make([hours, share, reports, days, perDay, ...ends], { by: [] }, lines, [byName(choice.kind || 'work', [named], () => ({ key: 'all', cells: [choice.names || quoted(words)] }))])
  }
  // Of colleagues a day can be one line, however many reports it had.
  const counts = team ? [] : [reports], people = team && who.people.length > 1 ? [amount(PEOPLE, 'count')] : []
  if (second) return make([hours, share, ...counts, team && bys.some(({ of }) => of === 'person') ? personDays : days, ...ends])
  if (team && by === 'person') {
    // Everybody is there, also without any report: the missing days say so.
    const gaps = choice.narrowed ? null : await gapsOf(span, who.people, read), here = present([got]), all = choice.narrowed ? [] : who.people.filter(({ name }) => here({ person: name })).map(({ name }) => name)
    notes.push(...(gaps?.notes ?? []))
    // Somebody whose days are all short misses no day, and hours all the same.
    const ofGaps = (column: Column<Day>, kind: 'count' | 'hours') => amount<Line>({ ...column, value: some => { const names = new Set(some.map(({ person }) => person)); return column.value(gaps!.days.filter(({ person }) => names.has(person))) } }, kind)
    const amounts = [hours, ...(hasShare ? [share] : []), personDays, ...different('person'), ...(gaps?.known ? [amount(DAYS_MISSING, 'count'), ofGaps(SHORT, 'count'), ofGaps(MISSING, 'hours')] : []), ...ends], made = rowsBy([...lines, ...(gaps?.gaps ?? [])], bys, amounts, time, some => [total(some)])
    const missing = all.filter(name => !made.rows.some(({ keys: [key] }) => key === name)).map(name => ({ keys: [name], items: [], cells: [name, ...amounts.map(({ value }) => value!([]))] }))
    return draft({ title, notes, reach, behind: behindOf(source), first: () => TOTAL, ...made, rows: [...made.rows, ...missing] }, q, today)
  }
  if (by === 'hour') return make([hours, share, days])
  if (by === 'work') return make([hours, ...[share, ...counts, ...people, days, ...ends].map(col => ({ ...col, quiet: col !== reports }))], { numbered: WORK })
  if (team) return make([hours, share, ...people, days, ...ends, ...different(first.of)])
  if (by === 'kind' && !q.by) notes.push(...meetingNote(got, lines))
  return make([hours, share, reports, ...(by === 'day' ? [] : [days]), ...(inTime && by !== 'day' ? [perDay] : []), ...ends, ...different(first.of)])
}
