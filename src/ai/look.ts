import type { CalendarMeeting, HrsReport } from '../meetingsToReport'
import type { Commitment } from '../commitments'
import type { InsightMonth } from '../personalInsights'
import type { Route } from '../smartLog'
import type { HoursEntry, TeamPerson, TeamRow } from '../teamView'
import type { ProjectMission } from '../types/hrs'
import type { Query, Table } from './contract'
import { caps } from './look/caps'
import { SELF } from './look/choose'
import { days } from './look/days'
import { hours } from './look/hours'
import { meetings } from './look/meetings'
import { reader, type Reader } from './look/read'
import { given, nothing } from './tables'

// The answers of the app to an engine. The engine asks and never computes: the numbers come from the months of My month, the hours
// of Team, the calendar and the caps, so they are the same as on those screens. What did not load is a note, never a zero.

export type LookMeeting = CalendarMeeting & { customer: string; people: string[]; reported: boolean }
export type LookSource = {
  /** The day in Israel, and this moment for the meetings that are over. */
  today: string
  now: number
  /** A month (YYYY-MM) as My month has it. It throws when it does not load. */
  month: (month: string) => Promise<InsightMonth>
  /** The name of a customer on this device. */
  shown: (customer: string) => string
  /** The tasks of Smart Log with the nicknames it learned. */
  routes: Route[]
  /** The reports of a day with their times, which HRS leaves out of a month. */
  day: (date: string) => Promise<HrsReport[]>
  /** The meetings of a month that the filter on Log shows, and whether they are among these reports. null: its calendar was never synced. */
  meetings: (month: string, reports: HrsReport[]) => LookMeeting[] | null
  /** Supabase knows this person as a manager. */
  manager: boolean
  /** Only for somebody who has the Team tab. `rows` are the synced reports of everybody in a month. */
  team: null | {
    people: TeamPerson[]
    self: string
    hours: (id: string, from: string, to: string) => Promise<HoursEntry[]>
    rows: (month: string) => Promise<TeamRow[]>
  }
  /** The shared tasks with their caps, null when they are not known. */
  missions: ProjectMission[] | null
  /** Minutes that everybody reported on a project, of all time or in these days. null: unknown. */
  used: (customer: string, project: string, days?: { start: string; end: string }) => Promise<number | null>
  /** Seconds that everybody reported on a shared task. */
  taskUsed: (id: string) => number | undefined
  /** null: they did not load. */
  goals: Commitment[] | null
}

/** Computes one table for each question. It never throws. */
export async function lookUp(queries: Query[], source: LookSource): Promise<Table[]> {
  const read = reader(source)
  return Promise.all(queries.map(async query => {
    const table = await answer(query, source, read).catch(() => nothing('', ['This could not be looked up.']))
    return { ...table, notes: [...new Set([...(table.head.length && !table.rows.length ? ['None.'] : []), ...table.notes])] }
  }))
}

/** Which of the four kinds of tables a question asks for. A colleague makes it one about the team. no: why there is no answer to it. */
export type Subject = { kind: 'caps' | 'meetings' | 'days' | 'hours'; team: boolean; narrowed: boolean; no?: Table }
export function subjectOf(q: Query, source: LookSource): Subject {
  const of = (kind: Subject['kind'], team = false, narrowed = false, no?: Table): Subject => ({ kind, team, narrowed, no })
  if (q.about === 'caps') return of('caps')
  if (q.about === 'team' && q.only === 'toReport') return of('meetings', true, false, nothing('Meetings to report', ['Only your own calendar is known here.']))
  if (q.about === 'meetings' || q.only === 'toReport') return of('meetings')
  const team = q.about === 'team' || q.by === 'person' || q.people.some(name => !SELF.test(name.trim())), narrowed = given([...q.customers, ...q.projects, ...q.tasks, q.words]).length > 0
  const no = team && !source.team?.people.length ? nothing('Team', [source.manager ? 'The team is not available.' : 'Only a manager sees this.']) : undefined
  return of(q.only || (q.about === 'days' && !narrowed) ? 'days' : 'hours', team, narrowed, no)
}
async function answer(q: Query, source: LookSource, read: Reader): Promise<Table> {
  const { kind, team, narrowed, no } = subjectOf(q, source)
  if (no) return no
  if (kind === 'caps') return caps(q, source, read)
  if (kind === 'meetings') return meetings(q, source, read)
  if (kind === 'days') return days(q, team, narrowed, source, read)
  return hours(q.about === 'days' && !q.by ? { ...q, by: 'day' } : q, team, source, read)
}
