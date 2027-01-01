import { dayWords } from '../../allocationDates'
import { clock } from '../../clock'
import { meetingKey, meetingsToReport, pastMidnight, type HrsReport } from '../../meetingsToReport'
import { monthTitle, plural } from '../../monthModel'
import type { InsightMonth } from '../../personalInsights'
import type { Route } from '../../smartLog'
import { fold } from '../../teamView'
import type { Query, Table } from '../contract'
import type { LookMeeting, LookSource } from '../look'
import { findName, hasEither, hasWords, type Known } from '../names'
import { given, isPeriod, nothing, several, spansOf, tabulate, titled, total, within, type Column, type Span } from '../tables'
import { knownAs, placesOf, routesOf, SELF } from './choose'
import { grouped, HEADS, inOrder, measured } from './groups'
import { HOURS, SHARE } from './hours'
import { isLost, isTimed, type Got, type Reader } from './read'

// The calendar of the person: whose meetings they are, and which of them are reported.

/** So many days are asked for their times when a meeting looks open. */
const OPEN_DAYS = 31
export type Meeting = { date: string; from: string; to: string; minutes: number; subject: string; customer: string; people: string[]; state: 'Reported' | 'To report' | 'Past midnight' | 'Later' }
export const MEETINGS: Column<Meeting> = { head: 'Meetings', value: list => list.length, text: String }
export const TO_REPORT: Column<Meeting> = { head: 'To report', value: list => list.filter(meeting => meeting.state === 'To report').length, text: String }

/** With the days that are still to come: a list has their meetings, too. */
export const asked = (span: Span): Span => ({ ...span, to: span.until || span.to })
/** What a question about meetings is about. kept: the meetings of each of its times. none: there is nothing to show, and the notes say why. */
export type Calendar = { spans: Span[]; got: (Got & { found: Meeting[]; months: InsightMonth[] })[]; choice: ReturnType<typeof chooseMeetings>; kept: Meeting[][]; notes: string[]; none: boolean }
export async function meetingsFor(q: Query, source: LookSource, read: Reader): Promise<Calendar> {
  const spans = spansOf(q, source.today)
  const got = await Promise.all(spans.map(async span => {
    const whole = asked(span), { months, lost, gone } = await read.months(whole), { found, unsure } = await calendars(months, whole, source, read)
    const unknown = months.filter((_, i) => !found[i]).map(({ month }) => month)
    return {
      away: [], gone: [...gone, ...unknown], months, found: found.flatMap(list => list ?? []),
      lost: [
        ...lost, ...(unknown.length ? [`The calendar of ${several(unknown.map(monthTitle), 12)} was never synced.`] : []),
        ...(unsure ? [`Without the times of ${plural(unsure, 'day')}, a meeting that was reported in other words counts as open.`] : [])
      ]
    }
  }))
  const choice = chooseMeetings(q, got.flatMap(({ found }) => found), source), notes = [...choice.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost)]
  const none = choice.none || isLost(spans.map(asked), got, null)
  return { spans, got, choice, notes, none, kept: got.map(({ found }) => found.filter(meeting => choice.fits(meeting) && (q.only !== 'toReport' || meeting.state === 'To report'))) }
}
/** The day says it and not the state: a meeting of next week can be reported already, and its hours belong to no day until today. */
const isAhead = (span: Span, { date, state }: Meeting, today: string) => span.from <= today && (state === 'Later' || date > today)
/** In sums, what is still to come is only named, unless the question is about nothing else. isKnown: there is a calendar for all of it. */
export function ahead(span: Span, meetings: Meeting[], today: string, { list, isKnown }: { list: boolean; isKnown: boolean }) {
  const later = meetings.filter(meeting => isAhead(span, meeting, today))
  return later.length ? [`${later.length} ${list ? 'of them' : 'more'} ${later.length > 1 ? 'are' : 'is'} still to come: ${clock(total(later))}.`] : span.until && isKnown ? ['None after today.'] : []
}
export const counted = (span: Span, meetings: Meeting[], today: string) => meetings.filter(meeting => !isAhead(span, meeting, today))
/** A meeting with three people is one meeting of each of them. */
export const eachPerson = (meetings: Meeting[]) => meetings.flatMap(meeting => (meeting.people.length ? meeting.people : ['No names']).map(person => ({ ...meeting, person })))

export async function meetings(q: Query, source: LookSource, read: Reader): Promise<Table> {
  const { today, shown } = source, { spans, got, choice, kept, notes, none } = await meetingsFor(q, source, read), open = q.only === 'toReport', list = spans.length === 1 && (q.list || (open && !q.by))
  const by = q.by === 'project' || q.by === 'task' ? 'customer' : q.by
  const title = titled(open ? 'Meetings to report' : 'Meetings', list && !open ? spans.map(asked) : spans, { by: list ? '' : by, names: choice.names, words: q.words.trim() })
  if (none) return nothing(title, notes)
  notes.push(...ahead(spans[0], kept[0], today, { list, isKnown: !open && !got[0].gone.length }))
  if (list) return tabulate<Meeting>({
    title, notes, newest: true, heads: ['Day', 'Time', 'Meeting', 'Customer', ...(open ? [] : ['State'])], columns: [HOURS], first: plural(kept[0].length, 'meeting'),
    groups: kept[0].map(meeting => ({ items: [meeting], cells: [dayWords(meeting.date, today), `${meeting.from}–${meeting.to}`, meeting.subject, meeting.customer && shown(meeting.customer), ...(open ? [] : [meeting.state])] }))
  })
  const sums = kept.map((list, i) => counted(spans[i], list, today)), [found] = sums
  if (spans.length > 1) return measured(title, notes, spans, [MEETINGS, HOURS, TO_REPORT], sums, got.map(({ gone }) => !gone.length))
  if (!by) {
    const states = (['Reported', 'To report', 'Past midnight', 'Later'] as const).map(state => ({ cells: [state], items: found.filter(meeting => meeting.state === state) })).filter(({ items }) => items.length)
    return tabulate<Meeting>({ title, notes, heads: [''], columns: [MEETINGS, HOURS, SHARE], groups: states.length ? states : [{ cells: ['All'], items: [] }] })
  }
  // It is still one in the sum.
  const each = by === 'person' ? eachPerson(found) : found.map(meeting => ({ ...meeting, person: '' }))
  return tabulate<Meeting>({
    title, notes, all: found, newest: isPeriod(by), heads: HEADS[by], columns: by === 'person' ? [MEETINGS, HOURS, TO_REPORT] : [MEETINGS, HOURS, SHARE, TO_REPORT],
    groups: inOrder(by, [...grouped(by, each, spans[0], got[0].gone, today, ({ customer, person }) => (by === 'person' ? { key: person, cells: [person] } : { key: fold(customer), cells: [customer ? shown(customer) : 'No customer'] })).values()])
  })
}
/** The meetings of each month, null without a calendar. One that was reported in other words is known by its times alone, so as on Log the days
 *  on which a meeting looks open are asked for theirs. unsure: the days for which that was not possible. */
async function calendars(months: InsightMonth[], span: Span, source: LookSource, read: Reader) {
  const look = (timed: Map<string, HrsReport[]>) => months.map(({ month, rows }) => {
    const reports = rows.filter(({ date }) => !timed.has(date)).map((row): HrsReport => ({ ...row, comment: row.comment ?? '' })), all = source.meetings(month, [...reports, ...[...timed.values()].flat()])
    return all && meetingsOf(all, month, source.now).filter(meeting => within(span, meeting.date))
  })
  const first = look(new Map()), untimed = new Set(months.flatMap(({ rows }) => rows).filter(row => !isTimed(row)).map(({ date }) => date))
  const dates = given(first.flatMap(list => list ?? []).filter(({ state, date }) => (state === 'To report' || state === 'Past midnight') && untimed.has(date)).map(({ date }) => date)).sort()
  const days = await Promise.all(dates.slice(-OPEN_DAYS).map(async date => ({ date, reports: await read.day(date) }))), timed = new Map(days.flatMap(({ date, reports }) => (reports ? [[date, reports] as const] : [])))
  return { found: timed.size ? look(timed) : first, unsure: dates.length - timed.size }
}
/** Each meeting once, with what Log says about it. An entry for whole days is no meeting. */
function meetingsOf(all: LookMeeting[], month: string, now: number): Meeting[] {
  const reported = new Set(all.filter(meeting => meeting.reported).map(meetingKey)), isReported = (key: string) => reported.has(key), minutesOf = (time: string) => Number(time.slice(11, 13)) * 60 + Number(time.slice(14, 16))
  const open = new Set(meetingsToReport(all, month, now, isReported).rows.map(row => row.key)), late = new Set(pastMidnight(all, month, now, isReported))
  return [
    ...meetingsToReport(all, month, Infinity, () => false).rows.map(({ key, date, from, to, minutes, subject, meeting: { customer, people } }): Meeting => ({
      date, from, to, minutes, subject, customer, people, state: isReported(key) ? 'Reported' : open.has(key) ? 'To report' : 'Later'
    })),
    ...pastMidnight(all, month, Infinity, () => false).map((meeting): Meeting => ({
      date: meeting.startTime.slice(0, 10), from: meeting.startTime.slice(11, 16), to: meeting.endTime.slice(11, 16), minutes: 24 * 60 - minutesOf(meeting.startTime) + minutesOf(meeting.endTime),
      subject: meeting.subject.trim() || 'Meeting', customer: meeting.customer, people: meeting.people, state: isReported(meetingKey(meeting)) ? 'Reported' : late.has(meeting) ? 'Past midnight' : 'Later'
    }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from))
}
/** A meeting belongs to a customer or to a person when the calendar says so, and also when its title names them. */
function chooseMeetings(q: Query, all: Meeting[], source: LookSource) {
  const places = [...placesOf([], source.routes), ...given(all.map(({ customer }) => customer)).map(customer => ({ customer, project: '', task: '' }))]
  const people = given(all.flatMap(meeting => meeting.people)).map((name): Known => ({ key: name, label: name, ways: [name] })), said = hasEither(q.words)
  const notes: string[] = [], names: string[] = [], tests = [(meeting: Meeting) => said(meeting.subject)]
  const narrow = (asked: string[], known: Known[], belongs: (meeting: Meeting, key: string) => boolean, routes?: Route[]) => {
    const each = asked.flatMap(name => {
      const { hits, close } = findName(name, known, routes), titles = [name, ...hits.flatMap(({ ways }) => ways)].map(hasWords)
      const test = (meeting: Meeting) => titles.some(has => has(meeting.subject)) || hits.some(({ key }) => belongs(meeting, key))
      if (hits.length || all.some(test)) names.push(hits.length ? several(hits.map(({ label }) => label)) : name)
      else notes.push(`"${name}" fits no meeting.${close.length ? ` Closest: ${several(close.map(({ label }) => label))}.` : ''}`)
      return hits.length || all.some(test) ? [test] : []
    })
    if (asked.length) tests.push(meeting => each.some(test => test(meeting)))
    return !asked.length || each.length > 0
  }
  const fine = [
    narrow(given(q.customers), knownAs('customer', places, source), (meeting, key) => fold(meeting.customer) === key, routesOf(places, source)),
    narrow(given([...q.projects, ...q.tasks]), [], () => false),
    narrow(given(q.people).filter(name => !SELF.test(name)), people, (meeting, key) => meeting.people.includes(key))
  ]
  return { notes, none: fine.includes(false), names: names.join(' · '), fits: (meeting: Meeting) => tests.every(test => test(meeting)) }
}
