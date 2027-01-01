import type { Query } from '../ai/contract'
import type { LookSource } from '../ai/look'
import { meetingsFor } from '../ai/look/meetings'
import { reader } from '../ai/look/read'
import { monthsBetween, paceWindow } from '../capForecast'
import type { MonthEntries } from '../monthLoader'
import { monthEnd } from '../monthModel'
import { recentMonths, type InsightMonth } from '../personalInsights'
import { getSharedProjectKey } from '../sharedProjects'
import { projectCaps, taskCaps } from '../teamView'
import type { WorkRow } from './contract'
import type { Matters } from './dig'
import type { Grouping, Place } from './kept'
import { rowsOf } from './reports'
import type { CapSeen, Known } from './seen'
import { lineage } from './threads'

// What Botti knows besides the months on the screen: the caps with what is used of them, the goals, the meetings without a report, and the
// matters of older months. It is read from the same source as every answer, so a number is the same in both.

/** What is used of a cap is a request of its own, so only the projects with the most hours of this person are asked for, some at a time. */
const CAPS = 8, AT_ONCE = 3, RECENT = 3
/** So long the numbers of the caps are good when nothing has changed that this app knows of. Colleagues report, too. */
const FRESH = 5 * 60_000

async function some<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await work(items[i]) } }))
  return out
}
const ready = (entries: MonthEntries, months: string[]) => months.flatMap(month => { const entry = entries[month]; return entry?.state === 'ready' ? [entry.data] : [] })

export type Extras = Pick<Known, 'goals' | 'caps' | 'open' | 'closed'>

async function capsOf(months: InsightMonth[], closed: ReadonlySet<string>, { today, now, missions, used, taskUsed }: LookSource, place: Place): Promise<CapSeen[] | null> {
  if (!missions) return null
  const own = new Map<string, number>(), span = paceWindow(today, closed)
  for (const { customer, project, minutes } of months.flatMap(({ rows }) => rows)) { const key = getSharedProjectKey(customer, project); own.set(key, (own.get(key) ?? 0) + minutes) }
  const projects = projectCaps(missions).filter(({ key }) => own.has(key)).sort((a, b) => own.get(b.key)! - own.get(a.key)!).slice(0, CAPS)
  const tasks = taskCaps(missions, taskUsed).filter(({ projectKey }) => own.has(projectKey)).slice(0, CAPS).flatMap(({ id, name, used, cap }): CapSeen[] => {
    const mission = missions.find(one => one.id === id)
    return mission ? [{ customer: mission.customerName, project: mission.projectName?.trim() || mission.customerName, task: name, id, minutes: cap.minutes, used }] : []
  })
  const mark = JSON.stringify([span, projects.map(cap => [cap, own.get(cap.key)])]), last = place.caps, good = last?.mark === mark && now - last.at < FRESH
  const found = good ? last.found : await some(projects, async ({ customer, project, minutes, created }): Promise<CapSeen> => {
    const all = await used(customer, project), recent = all === null ? null : await used(customer, project, { start: span.from, end: span.to })
    return { customer, project, minutes, created, used: all, recent: recent === null ? null : { minutes: recent, ...span } }
  })
  // One that did not load is asked for again the next time.
  if (!good && found.every(({ used }) => used !== null)) place.caps = { mark, at: now, found }
  return [...found, ...tasks]
}
/** The meetings of this month that are over and have no report. null: its calendar was never synced. */
async function unreported(month: string, source: LookSource): Promise<Known['open']> {
  const from = `${month}-01`, end = monthEnd(month), to = end < source.today ? end : source.today
  if (from > source.today || !source.meetings(month, [])) return null
  const query: Query = { about: 'meetings', from, to, versusFrom: '', versusTo: '', customers: [], projects: [], tasks: [], people: [], words: '', by: '', only: 'toReport', list: true }
  const { kept } = await meetingsFor(query, source, reader(source))
  return kept[0]?.map(({ date, minutes, subject }) => ({ date, minutes, subject })) ?? null
}
/** It never fails. What did not load is null, and nothing is said about it. */
export async function extrasOf(entries: MonthEntries, month: string, source: LookSource, place: Place): Promise<Extras> {
  const months = ready(entries, recentMonths(month, RECENT)), closed = [...new Set(months.flatMap(({ holidays }) => holidays))]
  const [caps, open] = await Promise.all([capsOf(months, new Set(closed), source, place).catch(() => null), unreported(month, source).catch(() => null)])
  return { goals: source.goals, caps, open, closed }
}

/**
 * The matters with everything that is known of them. known: the months on the screen. What a question needs from before them is read for it.
 * group: which comments belong together, once all of them are there.
 */
export async function mattersOf(from: string, to: string, { month: read, today }: LookSource, entries: MonthEntries, known: string[], group: (rows: WorkRow[]) => Grouping | Promise<Grouping>): Promise<Matters> {
  const asked = from ? monthsBetween(from, to || today) : [], missing = asked.filter(month => entries[month]?.state !== 'ready')
  const found = await some(missing, month => read(month).then(data => [[month, { state: 'ready' as const, data, seen: null, made: null, at: 0 }]] as const).catch(() => []))
  const rows = rowsOf({ ...entries, ...Object.fromEntries(found.flat()) }, [...new Set([...asked, ...known])].sort(), today)
  return { rows, all: lineage(rows, await group(rows)), lost: missing.filter((_, i) => !found[i].length) }
}
