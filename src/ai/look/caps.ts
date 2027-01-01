import { monthsBetween } from '../../capForecast'
import { clock } from '../../clock'
import type { Commitment } from '../../commitments'
import { goalsFor, monthTitle } from '../../monthModel'
import { recentMonths } from '../../personalInsights'
import { capPercent } from '../../projectUsage'
import { getSharedProjectKey } from '../../sharedProjects'
import { projectCaps, taskCaps } from '../../teamView'
import type { Query, Table } from '../contract'
import type { LookSource } from '../look'
import { given, isCompared, nothing, several, spansOf, tabulate, when, type Column, type Span } from '../tables'
import { choose, keyOf, placeName, type Choice } from './choose'
import { NO_LINE, type Line, type Place, type Reader } from './read'

// The caps of projects and tasks, which everybody uses, and the goals of the person for a month.

export type Budget = Place & {
  kind: 'Project cap' | 'Task cap' | 'Goal'
  /** The month of a goal, and how it goes. */
  month?: string
  status?: string
  minutes: number
  /** A cap of a project, that everybody uses. */
  shared: boolean
  used: () => Promise<number | null>
  note?: string
}
export type Spent = Budget & { spent: number | null; inTime: (number | null)[] }
export const CAP: Column<Spent>[] = [
  { head: 'Hours', value: ([one]) => one.minutes, text: clock },
  { head: 'Used', value: ([one]) => one.spent, text: clock },
  { head: 'Left', value: ([one]) => (one.spent === null ? null : one.minutes - one.spent), text: left => (left < 0 ? `${clock(-left)} over` : clock(left)) },
  { head: 'Percent', value: ([one]) => capPercent(one.spent, one.minutes), text: percent => `${percent}%` }
]
export const isCap = ({ kind }: Budget) => kind !== 'Goal'
const goals = (data: Parameters<typeof goalsFor>[0] | null, today: string, mine: Commitment[]) => (data ? goalsFor(data, today, mine) : null)

/** What a question about limits is about, the fullest first. rows is empty when there is nothing to show, and the notes say why. */
export type Budgets = { title: string; spans: Span[]; choice: Choice; rows: Spent[]; notes: string[] }
export async function budgetsFor(q: Query, source: LookSource, read: Reader): Promise<Budgets> {
  const { today, missions, manager } = source, spans = q.from || q.to || isCompared(q) ? spansOf(q, today) : [], notes = spans.flatMap(span => span.notes)
  const months = spans.length ? given(spans.flatMap(span => monthsBetween(span.from, span.to))) : [today.slice(0, 7)]
  const mine = source.goals ?? [], set = mine.length ? await Promise.all(months.map(async month => ({ month, found: goals(await read.month(month), today, mine) }))) : []
  const budgets: Budget[] = [
    ...projectCaps(missions ?? []).map(({ customer, project, minutes }): Budget => ({ customer, project, task: '', kind: 'Project cap', minutes, shared: true, used: () => read.used(customer, project) })),
    ...taskCaps(missions ?? [], source.taskUsed).map(({ id, name, used, cap }): Budget => {
      const { customerName, projectName } = missions!.find(mission => mission.id === id)!
      return { customer: customerName, project: projectName?.trim() || customerName, task: name, kind: 'Task cap', minutes: cap.minutes, shared: false, used: async () => used }
    }),
    ...set.flatMap(({ month, found }) => (found ?? []).map((goal): Budget => ({
      customer: goal.customer, project: goal.project, task: '', kind: 'Goal', month, status: goal.status, minutes: goal.target, shared: false, used: async () => goal.actual,
      note: month === today.slice(0, 7) && goal.status !== 'Starts later' ? `${placeName({ ...goal, task: '' }, source)}: ${clock(goal.expected)} of the goal by today.` : undefined
    })))
  ]
  if (!missions) notes.push('The caps are not known.')
  if (!source.goals) notes.push('Your goals did not load.')
  notes.push(...set.filter(({ found }) => !found).map(({ month }) => `The goals of ${monthTitle(month)} are not known.`))

  const named = given([...q.customers, ...q.projects, ...q.tasks]).length > 0
  const asLine = ({ customer, project, task }: Budget): Line => ({ ...NO_LINE, customer, project, task, date: '' })
  const choice = choose({ ...q, words: '' }, budgets.map(asLine), source)
  // The database counts everybody's hours only for a manager and for those who report on the project themselves.
  const own = manager ? null : new Set((await Promise.all(recentMonths(today, 3).map(read.month))).flatMap(data => data?.rows ?? []).map(row => getSharedProjectKey(row.customer, row.project)))
  const isOwn = (budget: Budget) => !own || !isCap(budget) || own.has(keyOf.project(budget)), projects = new Set(choice.places?.map(keyOf.project))
  // The cap of its project is a limit for a task, too.
  const chosen = choice.none ? [] : budgets.filter(budget => (named ? choice.fits(asLine(budget)) || (!budget.task && projects.has(keyOf.project(budget))) : isOwn(budget)))
  const found = await Promise.all(chosen.map(async (budget): Promise<Spent> => {
    const open = !budget.shared || isOwn(budget)
    return { ...budget, spent: open ? await budget.used() : null, inTime: await Promise.all(spans.map(span => (budget.shared && open ? read.used(budget.customer, budget.project, { start: span.from, end: span.to }) : null))) }
  }))
  const names = (list: Budget[]) => several(given(list.map(budget => placeName(budget, source))), 5)
  const hidden = found.filter(budget => budget.shared && !isOwn(budget)), unknown = found.filter(budget => budget.spent === null && !hidden.includes(budget))
  if (hidden.length) notes.push(`Only a manager sees how much of ${names(hidden)} is used.`)
  if (unknown.length) notes.push(`How much of ${names(unknown)} is used did not load.`)
  const rows = found.filter(({ spent, minutes }) => q.only !== 'over' || (spent ?? 0) > minutes).sort((a, b) => (capPercent(b.spent, b.minutes) ?? -1) - (capPercent(a.spent, a.minutes) ?? -1))
  const what = given([rows.some(isCap) || !rows.length ? 'Caps' : '', rows.some(budget => !isCap(budget)) ? 'goals' : '']).join(' and ')
  const title = what[0].toUpperCase() + what.slice(1) + (choice.names && ` for ${choice.names}`), about = { title, spans, choice, rows }
  if (choice.none) return { ...about, rows: [], notes: [...choice.notes, ...notes] }
  if (!rows.length) return { ...about, notes: [...(q.only === 'over' && found.length ? ['None of them is over.'] : missions && source.goals ? ['There is no cap and no goal.'] : []), ...choice.notes, ...notes] }
  return { ...about, notes: [...choice.notes, ...(rows.some(isCap) ? ['Used is what everybody reported since the cap was set.'] : []), ...rows.flatMap(row => row.note ?? []), ...notes] }
}

export async function caps(q: Query, source: LookSource, read: Reader): Promise<Table> {
  const { title, spans, rows, notes } = await budgetsFor(q, source, read)
  if (!rows.length) return nothing(title, notes)
  const table = tabulate<Spent>({
    title, notes, heads: ['Project', 'Kind'], columns: [...CAP, ...spans.map((span, i): Column<Spent> => ({ head: when(span), value: ([one]) => one.inTime[i], text: clock }))],
    groups: rows.map(row => ({
      items: [row], cells: [placeName(row, source) + (row.task && ` · ${row.task}`), row.kind === 'Goal' ? `Your goal, ${monthTitle(row.month!)}, ${row.status!.toLowerCase()}` : row.kind]
    }))
  })
  return { ...table, total: [] }
}
