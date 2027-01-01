import type { Query, Table } from '../../ai/contract'
import type { Reader } from '../../ai/look/read'
import { titled, type Span } from '../../ai/tables'
import type { MailState } from '../../mail/contract'
import type { DigSource, Matters, Sorted } from '../dig'
import { plural } from '../../monthModel'
import type { Dig, Dimension } from '../page'
import { withOwn } from './own'
import { nothing, reportsOnce, tableOf, type Sheet } from './sheet'
import { inTurn, only } from './where'

// What the questions of one look have in common, and the last steps of every table: a filter, columns of one's own, what is asked of these, then the words.

export type Asked = {
  source: DigSource
  read: Reader
  sorted: Sorted | null
  /** The matters of some times, read once for all questions. undefined: nobody knows them here. null: they did not load. */
  matters: (spans: Pick<Span, 'from' | 'to'>[]) => Promise<Matters | null | undefined>
  mail: () => Promise<MailState | null | undefined>
}
/** A table that is done as soon as the tables before it are there: a formula can take a value out of them. */
export type Draft = (tables: Table[]) => Table
export function draft<T>(made: Sheet<T>, { about, calc, where = [] }: Dig, today: string): Draft {
  const [of] = made.by, [first, then] = inTurn(where, made.cols, calc), left = (count: number) => (of ? counted(count, about === 'meetings' && of === 'work' ? 'title' : of) : plural(count, 'row'))
  const sheet = { ...made, left, behind: made.behind && reportsOnce(made.behind) }
  return tables => tableOf(only(withOwn(only(sheet, first, today), calc, tables, today), then, today), today)
}
export const none = (title: string, notes: string[]): Draft => () => nothing(title, notes)

/** The same question for the rules of Smart Log. */
export const asQuery = (q: Dig, more: Partial<Query> = {}): Query => ({
  about: q.about === 'threads' || q.about === 'mail' || q.about === 'findings' ? 'reports' : q.about, from: q.from, to: q.to, versusFrom: q.versusFrom, versusTo: q.versusTo,
  customers: q.customers, projects: q.projects, tasks: q.tasks, people: q.people, words: q.words, by: '', only: q.only, list: q.list, ...more
})

/** What a table is about, in words. A meeting has a title where a report has a piece of work. */
export type About = Dimension | 'title' | 'mail'
const NAMES: Partial<Record<About, string>> = { mail: 'task', work: 'piece of work', thread: 'matter', hour: 'hour of the day' }
const nameOf = (of: About, sorted: Sorted | null) => (of === 'group' && sorted ? sorted.name : NAMES[of] ?? of)
/** "Hours by week and customer for Acme, 1–17 Dec 2026" */
export const titleOf = (what: string, spans: Span[], bys: (About | '')[], sorted: Sorted | null, about: { names?: string; words?: string } = {}) =>
  titled(what, spans, { ...about, by: bys.flatMap(of => (of ? [nameOf(of, sorted)] : [])).join(' and ') })
/** "12 pieces of work" */
export const counted = (count: number, of: About) => `${count} ${count === 1 ? NAMES[of] ?? of : of === 'work' ? 'pieces of work' : of === 'person' ? 'people' : `${NAMES[of] ?? of}s`}`

/** One dimension or two. Twice the same is one, and beside a second time there is room for one. */
export function bysOf<D extends Dimension>({ by: first, split: second }: { by: '' | D; split: '' | D }, usual: '' | D, isTwo = false): { by: '' | D; split: '' | D; hints: string[] } {
  const by = first || second || usual, split = first && second !== first ? second : ''
  return split && isTwo ? { by, split: '', hints: [`Two times are compared by ${by} only, so split ${split} was left out.`] } : { by, split, hints: [] }
}
