import { keyOf, placeName } from '../../ai/look/choose'
import { SORTS } from '../../ai/look/hours'
import type { Line } from '../../ai/look/read'
import { given, total, type Column } from '../../ai/tables'
import { clock } from '../../clock'
import { fold } from '../../teamView'
import type { WorkThread } from '../contract'
import type { Matters } from '../dig'
import type { Behind, Cell, Dig, Dimension, Field } from '../page'
import { byGroup, byHour, byName, byTime, isNotSorted, notSorted, type By } from './by'
import { counted, type About, type Asked } from './draft'
import { brief, type Col } from './sheet'

// What reports can be added up by: whose they are, what was done in them, when, the matter that they belong to, and the categories of an engine.

export const CUSTOMER: Field = { name: 'Customer', kind: 'name', of: 'customer' }, PROJECT: Field = { name: 'Project', kind: 'name', of: 'project' }, TASK: Field = { name: 'Task', kind: 'name', of: 'task' }, PERSON: Field = { name: 'Person', kind: 'name', of: 'person' }
export const NO_MATTER = 'No clear matter'
/** So many letters of a comment are read, when there are many of them. */
const COMMENT = 90
/** A column of Smart Log with the kind of its values. */
export const amount = <T>({ head: name, value }: Column<T>, kind: Field['kind'], more: Partial<Col<T>> = {}): Col<T> => ({ name, kind, value, ...more })
/** A part of everything, or in a table by two dimensions of what has the same first value. */
export function shareOf<T extends { minutes: number }>(all: T[], name = 'Share'): Col<T> {
  const whole = total(all)
  return { name, kind: 'percent', value: (items, within) => { const base = within ? total(within) : whole; return base ? (total(items) * 100) / base : null } }
}
const dates = (lines: Line[]) => lines.flatMap(({ date, kind }) => (kind === 'missing' ? [] : [date])).sort()
export const firstDay = (lines: Line[]) => dates(lines)[0] ?? null
/** From when to when it went on, for whatever is not a time itself. */
export const ENDS: Col<Line>[] = [{ name: 'First', kind: 'day', value: firstDay }, { name: 'Last', kind: 'day', value: lines => dates(lines).pop() ?? null }]
export const behindOf = ({ shown }: Asked['source']) => ({ date, from, to, minutes, customer, project, task, comment, person, taskId, kind }: Line): Behind[] =>
  (kind ? [] : [{ date, from, to, minutes, customer: shown(customer), project, task, comment, person, ...(taskId !== undefined && { taskId }) }])

/** The customers or the projects of some reports, the one with the most hours first. */
function namesOf(lines: Line[], nameOf: (line: Line) => string): Cell {
  const sums = new Map<string, number>()
  for (const line of lines) { const name = nameOf(line); sums.set(name, (sums.get(name) ?? 0) + line.minutes) }
  return given([...sums].sort((a, b) => b[1] - a[1]).map(([name]) => name)).join(', ') || null
}

const KINDS = new Map(SORTS)
/** For customers or for the own company. */
export const byKind = <T>(sortOf: (item: T) => (typeof SORTS)[number][0]): By<T> => byName('kind', [{ name: 'Kind', kind: 'name', of: 'kind' }], item => { const key = sortOf(item); return { key, cells: [KINDS.get(key)!] } })

/** The same words are the same work, whatever stands around them. */
const saying = (comment: string) => fold(comment).replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
/** Which matter each report belongs to. Those of a month and those that were put in order are the same ones, only written down twice. */
export function matterOf(times: Line[][], { rows, all: { threads, of } }: Matters) {
  const key = (report: Pick<Line, 'date' | 'customer' | 'minutes'> & { taskId?: number; comment?: string }) => [report.date, fold(report.customer), report.taskId ?? '', report.minutes, fold(report.comment ?? '')].join('\n')
  const known = new Map<string, number[]>(), found = new Map<Line, WorkThread>()
  rows.forEach((row, i) => known.set(key(row), [...(known.get(key(row)) ?? []), of[i]]))
  for (const lines of times) {
    const seen = new Map<string, number>()
    for (const line of lines) {
      const own = known.get(key(line)) ?? [], at = seen.get(key(line)) ?? 0, thread = threads[own[Math.min(at, own.length - 1)] ?? -1]
      seen.set(key(line), at + 1)
      if (thread) found.set(line, thread)
    }
  }
  return (line: Line) => found.get(line)
}

/** matter: of each report, or in words why nobody knows it. */
export type Known = Pick<Asked, 'source' | 'sorted'> & { team: boolean; matter: ((line: Line) => WorkThread | undefined) | string }
/** A dimension of reports, or in words why there is none. */
export function reportsBy(of: Dimension, known: Known): By<Line> | string {
  const { source, sorted, team, matter } = known, { shown, internal } = source, whose = [PROJECT, { ...CUSTOMER, quiet: true }], place = (line: Line) => [placeName(line, source), shown(line.customer)]
  switch (of) {
    case 'customer': return byName(of, [CUSTOMER], line => ({ key: keyOf.customer(line), cells: [shown(line.customer)] }))
    case 'project': return byName(of, whose, line => ({ key: keyOf.project(line), cells: place(line) }))
    case 'task': return byName(of, [TASK, ...whose], line => ({ key: keyOf.task(line), cells: [line.task, ...place(line)] }))
    case 'work': return byName(of, [{ name: 'Comment', kind: 'text', of, words: text => brief(text, COMMENT) }, TASK, ...whose], line => ({ key: `${keyOf.task(line)}\u0000${saying(line.comment)}`, cells: [line.comment || 'No comment', line.task, ...place(line)] }))
    case 'person': return byName(of, [PERSON], ({ person }) => ({ key: person, cells: [person] }))
    case 'kind': return team && !internal ? 'Which customers are internal is not known for the team.' : byKind(({ customer, sort }) => (!team ? sort : internal!(customer) ? 'internal' : 'client'))
    case 'thread': {
      if (typeof matter === 'string') return matter
      // An issue can be on the tasks of two customers, so it is not only of the one that its matter is named by.
      const cols: Col<Line>[] = [
        { name: 'Matter', kind: 'name', of }, { ...CUSTOMER, value: lines => namesOf(lines, line => (matter(line) ? shown(line.customer) : '')) },
        { ...PROJECT, quiet: true, value: lines => namesOf(lines, line => (matter(line) ? placeName(line, source) : '')) }
      ]
      return byName(of, cols, line => {
        const thread = matter(line)
        return thread ? { key: thread.id, cells: [thread.name, shown(thread.customer), placeName({ ...thread, task: '' }, source)] } : { key: '', cells: [NO_MATTER, null, null] }
      })
    }
    case 'group': {
      const inner = !sorted ? 'There are no categories yet.' : sorted.of === 'mail' ? 'The categories are those of tasks from the mail.' : reportsBy(sorted.of, known)
      return typeof inner === 'string' ? inner : byGroup(sorted!.name, sorted!.groupOf, inner)
    }
    case 'hour': return byHour()
    default: return byTime(of)
  }
}

/** What was sorted into categories says in which one it is, too. */
export function withGroup<T>(by: By<T>, sorted: Asked['sorted']): By<T> {
  if (sorted?.of !== by.of) return by
  const rest = notSorted(sorted.groupOf), sort = <V extends { key: string; cells: Cell[] }>(value: V): V => ({ ...value, cells: [...value.cells, sorted.groupOf.get(value.key) ?? rest] })
  return { ...by, cols: [...by.cols, { name: sorted.name, kind: 'name', of: 'group', quiet: true }], places: item => by.places(item).map(sort), every: by.every && ((days, used) => by.every!(days, used).map(sort)) }
}
/** Only what is in some categories, for reports and for meetings. names: those that there are. What is in none is said, because nobody sorted it yet. */
export function sortedOut<T extends { minutes: number }>(q: Pick<Dig, 'groups'>, sorted: NonNullable<Asked['sorted']>, group: By<T>, inner: By<T>, times: T[][], what: About = sorted.of) {
  const all = [...new Map([...sorted.groupOf.values()].map(name => [fold(name), name])).values()], keyIn = (name: string) => (isNotSorted(name) ? '' : fold(name))
  const asked = given(q.groups), names = given(asked.map(name => (keyIn(name) ? all.find(other => fold(other) === fold(name)) ?? '' : notSorted(sorted.groupOf)))), keys = new Set(names.map(keyIn)), outside = new Map<string, T[]>()
  for (const item of times.flat()) for (const { key, item: part } of inner.places(item)) if (!sorted.groupOf.has(key)) outside.set(key, [...(outside.get(key) ?? []), part])
  return {
    names, none: asked.length > 0 && !names.length, times: asked.length ? times.map(items => [...new Set(items.flatMap(item => group.places(item).filter(({ key }) => keys.has(key)).map(({ item: part }) => part)))]) : times,
    notes: [
      ...asked.filter(name => !names.some(own => keyIn(own) === keyIn(name))).map(name => `There is no category "${name}". The categories are ${all.join(', ')}.`),
      ...(outside.size ? [`${counted(outside.size, what)} with ${clock(total([...outside.values()].flat()))} ${outside.size > 1 ? 'are' : 'is'} not sorted.`] : [])
    ]
  }
}
