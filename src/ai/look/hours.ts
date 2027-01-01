import { dayWords } from '../../allocationDates'
import { clock } from '../../clock'
import { workDays } from '../../commitments'
import { buildModel, monthEnd, plural, shareText } from '../../monthModel'
import type { InsightMonth } from '../../personalInsights'
import type { TeamPerson } from '../../teamView'
import type { Query, Table } from '../contract'
import type { LookSource } from '../look'
import { findName } from '../names'
import { against, given, isPeriod, NONE, nothing, quoted, several, spansOf, tabulate, titled, total, when, within, type Column, type Group, type Span } from '../tables'
import { choose, keyOf, knownAs, persons, placeName, placesOf, type Choice } from './choose'
import { comparedHead, grouped, HEADS, inOrder, inTime, measured, type By } from './groups'
import { isLost, lineOf, NO_LINE, present, timedLines, type Found, type Line, type Reader } from './read'

// Hours that were reported, by the person or by colleagues.

export const HOURS: Column<{ minutes: number }> = { head: 'Hours', value: total, text: clock }
export const SHARE: Column<{ minutes: number }> = { head: 'Share', value: total, text: shareText, part: true }
export const REPORTS: Column<Line> = { head: 'Reports', value: lines => lines.filter(line => !line.kind).length, text: String }
const dayCount = (lines: Line[]) => new Set(lines.filter(line => line.kind !== 'missing').map(line => line.date)).size
export const DAYS: Column<Line> = { head: 'Days', value: dayCount, text: String }
export const PER_DAY: Column<Line> = { head: 'Per day', value: lines => (dayCount(lines) ? total(lines) / dayCount(lines) : null), text: clock }
export const PEOPLE: Column<Line> = { head: 'People', value: lines => new Set(lines.map(line => line.person)).size, text: String }
export const DAYS_MISSING: Column<Line> = { head: 'Days missing', value: lines => lines.filter(line => line.kind === 'missing').length, text: String }

/** What a question about hours is about. lines: the reports of each of its times. none: there is nothing to show, and the notes say why. */
export type Reports = { spans: Span[]; who: ReturnType<typeof persons>; got: Found[]; choice: Choice; names: string; words: string; lines: Line[][]; notes: string[]; none: boolean }
export async function reportsFor(q: Query, team: boolean, source: LookSource, read: Reader): Promise<Reports> {
  const spans = spansOf(q, source.today, team), who = persons(q, team ? source.team : null), words = q.words.trim()
  const got = await Promise.all(spans.map(span => (team ? read.team(span, who.people) : read.own(span)))), choice = choose(q, got.flatMap(({ lines }) => lines), source)
  const notes = [...who.notes, ...choice.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost)], here = present(got)
  const about = { spans, who, got, choice, names: given([who.names, choice.names]).join(' · '), words, notes }
  if (who.none || choice.none || isLost(spans, got, team ? who.people : null) || (words && got.some(({ comments }) => !comments))) return { ...about, lines: [], none: true }
  const lines = got.map(found => found.lines.filter(line => here(line) && choice.fits(line))), later = total(got[0].later.filter(choice.fits))
  if (later) notes.push(`${clock(later)} more reported for later days.`)
  if (words && !lines.some(found => found.length)) {
    const { hits } = findName(words, knownAs('task', placesOf(got.flatMap(found => found.lines), source.routes), source))
    notes.push(`No comment has ${quoted(words)}.${hits.length ? ` Tasks with this name: ${several(given(hits.map(({ label }) => label)))}.` : ''}`)
  }
  return { ...about, lines, none: false }
}

export async function hours(q: Query, team: boolean, source: LookSource, read: Reader): Promise<Table> {
  const { today, shown } = source, { spans, who, got, choice, names, words, lines, notes, none } = await reportsFor(q, team, source, read), list = q.list && spans.length === 1
  const by = q.by || (choice.several ? choice.kind : team ? 'person' : '')
  const title = titled(`${team ? 'Team ' : ''}${list ? 'reports' : 'hours'}`.replace(/^./, letter => letter.toUpperCase()), spans, { by: list ? '' : by, names, words })
  if (none) return nothing(title, notes)

  if (list) {
    const all = lines[0].filter(line => !line.kind), rows = (team ? all : await timedLines(all, read)).sort(inTimeOrder)
    const timed = rows.some(line => line.from)
    return tabulate({
      title, notes, newest: true, first: plural(rows.length, 'report'), columns: [HOURS], heads: ['Day', ...(timed ? ['Time'] : []), ...(team ? ['Person'] : []), 'Project', 'Task', 'Comment'],
      groups: rows.map(line => ({
        items: [line], cells: [dayWords(line.date, today), ...(timed ? [line.from && `${line.from}–${line.to}`] : []), ...(team ? [line.person] : []), placeName(line, source), line.task, brief(line.comment)]
      }))
    })
  }

  const name = (line: Line) =>
    by === 'person' ? { key: line.person, cells: [line.person] } : by === 'customer' ? { key: keyOf.customer(line), cells: [shown(line.customer)] }
    : by === 'project' ? { key: keyOf.project(line), cells: [placeName(line, source)] } : { key: keyOf.task(line), cells: [line.task, placeName(line, source)] }
  // A day without any length of work is a day of the month, but of no customer.
  const groupsOf = (found: Line[], span: Span, gone: string[]) =>
    (by ? grouped(by, inTime(by) || by === 'person' ? found : found.filter(line => !line.kind), span, gone, today, name) : new Map([['', { cells: [], items: found }]]))
  if (spans.length > 1) {
    const whole = got.map(({ gone }) => !gone.length)
    if (!team && whole.every(Boolean)) notes.push(...workdayNotes(spans, got.map(({ months }) => months), choice.fits, today))
    return versus(title, by, spans, lines.map((found, i) => groupsOf(found, spans[i], [])), whole, notes)
  }

  const [found] = lines, [span] = spans, here = present(got)
  // What was asked for by its name is a part of all hours of that time. Inside another grouping it is all there is.
  const part = choice.narrowed && (!q.by || q.by === choice.kind), share = part ? { ...SHARE, head: 'Of all hours' } : SHARE, base = part ? got[0].lines : undefined
  if (team && by === 'person') {
    // Of somebody who was asked for by name nobody knows here which part of everybody's hours it is.
    const columns: Column<Line>[] = who.names ? [HOURS, DAYS] : [HOURS, SHARE, DAYS]
    if (choice.narrowed) return tabulate<Line>({ title, notes, columns, heads: HEADS.person, groups: inOrder(by, [...groupsOf(found, span, []).values()]) })
    // Everybody is there, also without any report: the missing days say so.
    const { gaps, known, notes: more } = await gapsOf(span, who.people, read)
    notes.push(...more)
    const groups = groupsOf([...found, ...gaps], span, [])
    for (const person of who.people) if (here({ person: person.name }) && !groups.has(person.name)) groups.set(person.name, { cells: [person.name], items: [] })
    return tabulate<Line>({ title, notes, columns: known ? [...columns, DAYS_MISSING] : columns, heads: HEADS.person, groups: inOrder(by, [...groups.values()]) })
  }
  if (team) return tabulate<Line>({
    title, notes, base, newest: isPeriod(by), heads: HEADS[by as By], columns: [HOURS, share, ...(who.people.length > 1 ? [PEOPLE] : []), DAYS], groups: inOrder(by as By, [...groupsOf(found, span, []).values()])
  })
  const columns = [HOURS, share, REPORTS, DAYS, PER_DAY]
  if (!by && !choice.narrowed) {
    notes.push(...meetingNote(got[0], found))
    const groups = SORTS.map(([sort, label]) => ({ cells: [label], items: found.filter(line => line.sort === sort && !line.kind) }))
    return tabulate<Line>({ title, notes, columns, heads: [''], all: found, groups: groups.filter(({ items }, i) => i < 2 || items.length) })
  }
  return tabulate<Line>({
    title, notes, base, newest: isPeriod(by), heads: by ? HEADS[by] : [choice.kind ? choice.kind[0].toUpperCase() + choice.kind.slice(1) : ''],
    columns: by === 'day' ? columns.slice(0, 3) : !by || inTime(by) ? columns : columns.slice(0, 4),
    groups: by ? inOrder(by, [...groupsOf(found, span, got[0].gone).values()]) : [{ cells: [choice.names || quoted(words)], items: found }]
  })
}
export const SORTS = [['client', 'Customers'], ['internal', 'Internal'], ['unknown', 'Unknown']] as const
export const inTimeOrder = (a: Line, b: Line) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from) || a.person.localeCompare(b.person)
export const brief = (comment: string) => (comment.length > 160 ? `${comment.slice(0, 159).trimEnd()}…` : comment)
/** How much of the hours was in meetings. It is part of them. */
export function meetingNote({ months }: Found, lines: Line[]) {
  const minutes = total(lines.filter(line => line.meeting))
  return minutes ? [`${months.every(data => data.calendar) ? '' : 'At least '}${clock(minutes)} of it in meetings.`] : []
}
/** The workdays of colleagues without any report, which count as missing days and nowhere else. days: with those that have too few hours. */
export async function gapsOf(span: Span, people: TeamPerson[], read: Reader) {
  const { days, gone, lost } = await read.teamDays(span, people)
  return {
    days: days.filter(day => day.state), known: !gone.length, notes: gone.length ? ['Missing days are not known, because the calendar did not load.'] : lost,
    gaps: days.filter(day => day.state === 'missing').map(({ date, person }): Line => ({ ...NO_LINE, date, person, kind: 'missing' }))
  }
}

/** Two times side by side: each customer with itself, and the first week with the first week. */
function versus(title: string, by: Query['by'], spans: Span[], groups: Map<string, Group<Line>>[], whole: boolean[], notes: string[]): Table {
  const all = groups.map(found => [...found.values()].flatMap(({ items }) => items))
  if (!by) return measured(title, notes, spans, [HOURS, REPORTS, DAYS, PER_DAY], all, whole)
  const keys = isPeriod(by) ? Array.from({ length: Math.max(...groups.map(found => found.size)) }, (_, i) => groups.map(found => [...found.keys()][i] ?? '')) : [...new Set(groups.flatMap(found => [...found.keys()]))].map(key => [key, key])
  const pairs = keys.map(pair => pair.map((key, i) => groups[i].get(key))).filter(pair => pair.some(group => group?.items.length)).map(pair => ({
    cells: isPeriod(by) ? [pair.map(group => group?.cells[0] ?? NONE).join(' / ')] : pair.find(Boolean)!.cells, items: pair.map(group => group?.items ?? [])
  }))
  if (!inTime(by)) pairs.sort((a, b) => total(b.items[0]) - total(a.items[0]) || total(b.items[1]) - total(a.items[1]))
  const row = ([now, then]: Line[][]) => against(whole[0] ? total(now) : null, whole[1] ? total(then) : null, clock)
  const table = tabulate<Line[]>({ title, notes, heads: HEADS[by], columns: [], newest: isPeriod(by), groups: pairs.map(({ cells, items }) => ({ cells: [...cells, ...row(items)], items })) })
  return { ...table, head: comparedHead(HEADS[by], spans), total: pairs.length > 1 ? ['Total', ...HEADS[by].slice(1).map(() => ''), ...row(all)] : [] }
}
/** What makes two times hard to compare. For the open month and a whole earlier one also the hours at the same point, which is what My month compares. */
export function workdayNotes(spans: Span[], months: InsightMonth[][], fits: (line: Line) => boolean, today: string) {
  const [first, second] = spans.map((span, i) => months[i].flatMap(data => workDays(data.month, data.days, data.holidays)).filter(({ date }) => within(span, date)).length)
  if (first === second) return []
  const notes = [`${when(spans[0])} has ${plural(first, 'workday')}, ${when(spans[1])} has ${second}.`]
  const open = spans.findIndex(({ from, to }) => from === `${today.slice(0, 7)}-01` && to === today), before = spans[1 - open], [now] = months[open] ?? [], [then] = months[1 - open] ?? []
  if (!now || !then || then.month >= now.month || before.from !== `${then.month}-01` || before.to !== monthEnd(then.month)) return notes
  const { like } = buildModel([then.month, now.month], { [then.month]: { state: 'ready', data: then }, [now.month]: { state: 'ready', data: now } }, today).views[0]
  if (like?.basis === 'matched') notes.push(`At the same point, after ${plural(like.workdays, 'workday')} (${when({ from: before.from, to: like.through })}): ${clock(total(like.rows.filter(row => row.minutes > 0).map(lineOf).filter(fits)))}.`)
  return notes
}
