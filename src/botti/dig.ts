import type { Table } from '../ai/contract'
import { subjectOf, type LookSource } from '../ai/look'
import { reader } from '../ai/look/read'
import { given } from '../ai/tables'
import type { MailState } from '../mail/contract'
import type { Lineage, WorkRow } from './contract'
import { capsOf } from './dig/caps'
import { OF_DAYS, wholeDaysOf } from './dig/days'
import { asQuery, none, type Asked, type Draft } from './dig/draft'
import { findingsOf } from './dig/findings'
import { hoursOf } from './dig/hours'
import { mailOf } from './dig/mail'
import { mattersOf } from './dig/matters'
import { calendarOf } from './dig/meetings'
import { nothing } from './dig/sheet'
import type { Dig, Dimension, Finding } from './page'

// The data behind every page. An engine asks in the words of a Dig, and the app gives a table: the same numbers as on its other screens,
// once in words for the engine and once as values for drawing. What did not load is a note, never a zero.

/** lost: the months of these days that did not load. */
export type Matters = { rows: WorkRow[]; all: Lineage; lost?: string[] }
/** Matters and mail can take minutes, because a comment or a mail may have to be read first. Nothing here is in a hurry. */
export type DigSource = LookSource & {
  /** The matters of the reports of these days. Those around them can be there as well, so that a matter has its whole story. null: they are not known. */
  threads?: (from: string, to: string) => Promise<Matters | null>
  /** What the mail asks for. Without it no mail is connected here. read is '' when the person did not allow it. */
  mail?: () => Promise<MailState>
  /** What stands out in the month that is shown. null: it is still being read. */
  findings?: () => Promise<Finding[] | null>
  /** Whether a customer is the own company. Without it only the person's own hours know that. */
  internal?: (customer: string) => boolean
  /** The customer behind one of these mail domains, as the person calls it, or ''. */
  customerOf?: (domains: string[]) => string
}
/** The categories that an engine made, ready to add up by. groupOf: the key of a customer, a task, a piece of work or a task from the mail → its category. */
export type Sorted = { name: string; of: Dimension | 'mail'; groupOf: ReadonlyMap<string, string> }
export { sortBy } from './dig/sort'

/** Computes one table for each question. It never throws. known: the tables of the conversation, which a formula can name by their number. */
export async function dig(digs: Dig[], source: DigSource, sorted: Sorted | null, known: Table[] = []): Promise<Table[]> {
  const kept = new Map<string, Promise<unknown>>(), once = <T>(key: string, job?: () => Promise<T>) => {
    if (!kept.has(key)) kept.set(key, job ? job().catch(() => null) : Promise.resolve(undefined))
    return kept.get(key) as Promise<T | null | undefined>
  }
  const asked: Asked = {
    source, sorted, read: reader(source), mail: () => once('mail', source.mail && (() => source.mail!())),
    matters: spans => { const from = spans.map(span => span.from).sort()[0], to = spans.map(span => span.to).sort().reverse()[0]; return once(`${from} ${to}`, source.threads && (() => source.threads!(from, to))) }
  }
  const lost = () => nothing('', ['This could not be looked up.']), drafts = await Promise.all(digs.map(q => draftOf(q, asked).catch((): Draft => lost)))
  // One after the other, because a formula can name a table of the same look.
  return drafts.reduce<Table[]>((tables, draft) => { let table = lost(); try { table = draft([...known, ...tables]) } catch { /* a table without rows says it */ } return [...tables, table] }, [])
}

async function draftOf(q: Dig, asked: Asked): Promise<Draft> {
  if (q.about === 'threads') return mattersOf(q, asked)
  if (q.about === 'mail') return mailOf(q, asked)
  if (q.about === 'findings') return findingsOf(q, asked)
  const dims = [q.by, q.split], isSorted = q.groups.length > 0 || dims.includes('group'), ofPeople = dims.includes('person') || (isSorted && asked.sorted?.of === 'person')
  const { kind, team, narrowed, no } = subjectOf(asQuery(q, { by: ofPeople ? 'person' : '' }), asked.source)
  if (no) return none(no.title, no.notes)
  if (kind === 'caps') return capsOf(q, asked)
  if (kind === 'meetings') return calendarOf(q, asked)
  const whole = !isSorted && dims.every(of => OF_DAYS.includes(of))
  return asked.source.team && team ? ofTeam(await hours(), asked.source.team) : hours()

  function hours() {
    if (kind === 'days' && whole) return wholeDaysOf(q, team, narrowed, asked)
    return hoursOf(q.about === 'days' && !given(dims).length ? { ...q, by: 'day' } : q, team, asked, q.only ? ['A whole day has no customer and no kind of work, so these are the hours of all days.'] : [])
  }
}
/** An engine that is asked "am I the one with the most hours?" has to know which of these people is asking. */
function ofTeam(made: Draft, { people, self }: NonNullable<LookSource['team']>): Draft {
  return tables => {
    const table = made(tables), { data } = table, own = people.find(({ id }) => id === self)?.name, at = data?.fields.findIndex(({ of }) => of === 'person') ?? -1
    if (!own || !data?.rows.some(row => row[at] === own)) return table
    const hint = `${own} is the person who asks.`
    return { ...table, notes: [...table.notes, hint], data: { ...data, hints: [...(data.hints ?? []), hint] } }
  }
}
