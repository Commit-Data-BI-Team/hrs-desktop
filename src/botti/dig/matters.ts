import { choose } from '../../ai/look/choose'
import { DAYS, HOURS } from '../../ai/look/hours'
import { isLost, lineOf, notLoaded, type Line } from '../../ai/look/read'
import { hasEither } from '../../ai/names'
import { given, isCompared, spansOf, total, within, type Span } from '../../ai/tables'
import { clock } from '../../clock'
import { monthTitle } from '../../monthModel'
import type { WorkThread } from '../contract'
import type { DigSource, Matters } from '../dig'
import type { Dig, Dimension } from '../page'
import { daysOf, rowsBy, type By } from './by'
import { dayRows } from './daily'
import { asQuery, draft, none, titleOf, type Asked, type Draft } from './draft'
import { hoursOf } from './hours'
import { reaching } from './reach'
import { amount, behindOf, ENDS, reportsBy, sortedOut, withGroup, type Known } from './reports'
import { TOTAL, wholes, type Col, type Row, type Sheet } from './sheet'
import { sortedIn } from './sort'

// Matters from their first report to their last one. The reports are put in order elsewhere, here a matter becomes a row.

/** What the rows are made of. places: where the reports that were asked for stand in found.rows. lines: the same ones. matter: of each of them, if it has one. */
type Asking = { q: Dig; span: Span; source: DigSource; found: Matters; places: number[]; lines: Line[]; matter: (line: Line) => WorkThread | undefined; thread: By<Line> }
export type Form = (asking: Asking) => Pick<Sheet<Line>, 'cols' | 'rows' | 'by' | 'notes'> & Partial<Sheet<Line>>
/** What a row is, by the dimension that asks for it. */
const FORMS: Partial<Record<Dimension, Form>> = { thread: matterRows, day: dayRows }

export async function mattersOf(q: Dig, asked: Asked): Promise<Draft> {
  const by = q.by || 'thread', form = FORMS[by]
  // The matters of each customer or of each week are their hours, and so are those of two times.
  if (!form || q.split || isCompared(q)) return hoursOf({ ...q, about: 'reports', by, split: q.split || (by === 'thread' ? '' : 'thread'), only: '', list: false }, false, asked)
  const { source } = asked, { today } = source, [span] = spansOf(q, today), words = q.words.trim(), title = (names = '') => titleOf('Matters', [span], [by === 'thread' ? '' : by], null, { names, words }), found = await asked.matters([span])
  if (!found) return none(title(), [found === null ? 'The matters did not load.' : 'Matters are not known here.'])

  const sorted = sortedIn(asked.sorted, found, source), { rows, all: { threads, of }, lost = [] } = found, reports = rows.map(row => lineOf({ category: 'unknown', meeting: false, ...row })), place = new Map(reports.map((line, i) => [line, i])), matter = (line: Line) => threads[of[place.get(line)!]]
  const during = reports.filter(({ date }) => within(span, date)), choice = choose({ ...asQuery(q), words: '' }, during, source), notes = [...choice.notes, ...span.notes, ...notLoaded(lost.map(monthTitle))], got = [{ gone: lost, away: [], lost: [] }], said = hasEither(words)
  let lines = during.filter(choice.fits), { names } = choice
  if (choice.none || isLost([span], got, null)) return none(title(names), notes)
  // Who looks for a word gets the whole matter in which it stands.
  if (words) { const hits = new Set(reports.filter(line => said(line.comment) || said(matter(line)?.name ?? '')).map(matter)); lines = lines.filter(line => matter(line) && hits.has(matter(line))) }
  const known: Known = { ...asked, sorted, team: false, matter }, thread = withGroup(reportsBy('thread', known) as By<Line>, sorted)
  if (q.groups.length) {
    const group = reportsBy('group', known)
    if (typeof group === 'string') return none(title(names), [group, ...notes])
    const out = sortedOut(q, sorted!, group, reportsBy(sorted!.of as Dimension, known) as By<Line>, [lines])
    notes.push(...out.notes)
    names = given([names, out.names.join(', ')]).join(' · ')
    if (out.none) return none(title(names), notes)
    lines = wholes(out.times[0])
  }
  const made = form({ q, span, source, found, lines, places: lines.map(line => place.get(line)!), matter, thread })
  const reach = reaching(q, { days: daysOf(span), got, sorted, threads: threads.map(({ id }) => id) })
  return draft({ title: title(names), reach, behind: behindOf(source), ...made, notes: [...notes, ...made.notes] }, q, today)
}

/** A row for each matter, in the order in which they began. */
function matterRows({ span: { from, to }, found: { all }, lines, matter, thread }: Asking): ReturnType<Form> {
  const silent = total(lines.filter(line => !matter(line))), some = lines.filter(matter), nameOf = new Map(all.threads.map(({ id, name }) => [id, name])), shown = given(some.map(line => matter(line)!.id)).map(id => all.threads.find(one => one.id === id)!)
  const cols: Col<Line>[] = [
    ...ENDS, { name: 'Since', kind: 'day', quiet: !shown.some(({ first }) => first < from), value: ([line]) => (line ? matter(line)!.first : null) }, amount(DAYS, 'count'), amount<Line>(HOURS, 'hours'), { name: 'Steps', kind: 'count', value: some => new Set(some.map(line => `${matter(line)!.id} ${line.date}`)).size },
    { name: 'After', kind: 'text', quiet: !shown.some(({ after }) => after.length), value: ([line]) => (line && matter(line)!.after.flatMap(({ id }) => nameOf.get(id) ?? []).join(', ')) || null },
    { name: 'Comes again', kind: 'name', quiet: !shown.some(({ series }) => series), value: ([line]) => (line && matter(line)!.series ? 'yes' : 'no') }
  ]
  const { rows, ...made } = rowsBy(some, [thread], cols, { days: [], gone: [] }, some => [total(some)]), ends = ({ items }: Row<Line>) => ENDS.map(({ value }) => value!(items)).join()
  return {
    ...made, rows: rows.sort((a, b) => ends(a).localeCompare(ends(b))), first: () => TOTAL, newest: true, extra: rows => ({ threads: { all, ids: rows.map(({ keys: [id] }) => id), days: [from, to] } }),
    notes: silent ? [`${clock(silent)} more have no comment that says what they are about.`] : []
  }
}
