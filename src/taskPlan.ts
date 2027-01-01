import { TASK_LENGTHS, type Plan, type PlanTask } from './ai/contract'
import { typedHours } from './capForecast'
import { getSharedProjectKey } from './sharedProjects'

// New shared tasks before they are added: where they go, what a failed try has left of them, and the tasks that an engine
// found in the documents of a project, as the person reads and changes them.

/** Where new tasks go. The epic and the cap are those of the project, so they never come along to another task in HRS. */
export type TaskPlace = {
  customer: string
  /** The task in HRS. It says the project, too. */
  task: string | null
  /** The epic that was chosen here. null: the one that the customer has. */
  epic: string | null
  /** What was typed as the cap of the project. null: not touched. */
  cap: string | number | null
}
export const placeOf = (customer: string, task: string | null): TaskPlace => ({ customer, task, epic: null, cap: null })
/** The cap of the project where new tasks go: what stands in the field, what of it is new for the team, and what holds then.
    When nobody typed one it is the cap that is set, also when that is 0, else the hours of the documents. */
export function capFor(place: TaskPlace, set?: { hours: number; fixed: boolean }, total = 0) {
  // What only a colleague can change stays as it is.
  const cap = set?.fixed ? null : place.cap
  const shown = cap ?? set?.hours ?? (total || ''), hours = set && cap === null ? null : typedHours(shown) ?? null
  const changed = hours === set?.hours ? null : hours
  return { shown, changed, holds: changed ?? set?.hours ?? null, typed: cap !== null }
}

/** What a try has made of a task already. The next one goes on from there, and nothing is made twice. */
export type MadeTask = {
  tried?: boolean
  issueKey?: string
  missionId?: string
  /** It was added, and only the team does not have it yet. It is sent there again by itself. */
  added?: boolean
}
/** Which task it was. In another project, under another epic or with another name it is another one. */
export const triedKey = (customer: string, project: string, epic: string, name: string) => [getSharedProjectKey(customer, project), epic, nameKey(name)].join('\u0000')

export type PlanRow = {
  id: number
  /** null: not touched. A task that the team has already stays out then. */
  on: boolean | null
  name: string
  notes: string
  /** What was typed. null: the hours of the documents. */
  hours: string | null
  given: Pick<PlanTask, 'hours' | 'days'>
  added: boolean
}
export type TaskPlan = {
  files: string[]
  rows: PlanRow[]
  /** The hours of the whole project in the documents, 0 when they do not say them. */
  total: number
  note: string
  /** The hours of one working day, for tasks that were given in days. */
  day: string | number
  /** The person has changed something, so it is not put away without a question. */
  changed: boolean
}

/** The hours of a working day when the documents do not say them. */
const DAY = 9
export const planOf = (files: string[], { tasks, total, day, note }: Plan): TaskPlan => ({
  files, total, note, day: day || DAY, changed: false,
  rows: tasks.map(({ name, description, hours, days }, id) => ({ id, on: null, name, notes: description, hours: null, given: { hours, days }, added: false }))
})

/** Two spellings of one name. */
export const nameKey = (name: string) => name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

export const PLAN_NEEDS = { name: 'Enter a name.', twice: 'Another task has this name.', hours: 'Write 40 or 40:30.' }
export type PlanView = {
  row: PlanRow
  /** The team has a task of this name in this project. */
  there: boolean
  on: boolean
  /** What stands in the field, and its number: null for none. */
  hours: string | number
  length: number | null
  problem: string
}

/** What is chosen, what it sums up to and what has to be put right first. `taken`: the names of the tasks that the project has. */
export function reviewPlan(plan: TaskPlan, taken: ReadonlySet<string>) {
  const day = typedHours(plan.day) || DAY, names = new Map<string, number>()
  const rows = plan.rows.map(row => {
    const key = nameKey(row.name), there = !row.added && taken.has(key), on = row.added || (row.on ?? !there)
    if (on) names.set(key, (names.get(key) ?? 0) + 1)
    return { row, key, there, on, hours: row.hours ?? (row.given.hours || row.given.days * day || '') }
  })
  const view: PlanView[] = rows.map(({ key, ...row }) => {
    const typed = typedHours(row.hours)
    return {
      ...row, length: typed || null,
      problem: !row.on || row.row.added ? '' : !key ? PLAN_NEEDS.name : names.get(key)! > 1 ? PLAN_NEEDS.twice : typed === null ? PLAN_NEEDS.hours : ''
    }
  })
  const chosen = view.filter(({ on, row }) => on && !row.added)
  return {
    view, chosen, added: view.filter(({ row }) => row.added).length,
    sum: view.reduce((sum, { on, length }) => sum + (on && length ? length : 0), 0),
    /** Tasks were given in days, so the length of a day counts. */
    inDays: plan.rows.some(({ given, hours }) => hours === null && !given.hours && given.days > 0),
    ready: chosen.length > 0 && !chosen.some(({ problem }) => problem) && typedHours(plan.day) !== null
  }
}

export const changeRow = (plan: TaskPlan, id: number, change: Partial<PlanRow>): TaskPlan => ({
  ...plan, rows: plan.rows.map(row => row.id === id ? { ...row, ...change, name: (change.name ?? row.name).slice(0, TASK_LENGTHS.name), notes: (change.notes ?? row.notes).slice(0, TASK_LENGTHS.notes) } : row)
})
/** "8 tasks" */
export const tasksText = (count: number) => `${count} ${count === 1 ? 'task' : 'tasks'}`
