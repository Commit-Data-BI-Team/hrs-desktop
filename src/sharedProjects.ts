import dayjs from 'dayjs'
import { clock } from './clock'
import type { SharedProjectHours } from './types/hrs'

export type SharedProjectSourceEntry = {
  employeeId?: string | number | null
  employee: string
  customer: string
  rawCustomer?: string
  project?: string | null
  task: string
  minutes: number
  taskId?: string | null
}

export type SharedProjectTaskTotal = {
  task: string
  totalMinutes: number
}

export type SharedProjectEmployeeTotal = {
  employeeId?: string
  employee: string
  totalMinutes: number
  tasks: SharedProjectTaskTotal[]
}

export type SharedProjectSummary = {
  key: string
  customer: string
  rawCustomer: string
  project: string
  totalMinutes: number
  taskIds: string[]
  tasks: SharedProjectTaskTotal[]
  employees: SharedProjectEmployeeTotal[]
}

export type SharedProjectCapSource = {
  customerName: string
  projectName?: string | null
  cappedHours?: number | null
  projectCappedHours?: number | null
  projectBudgetCreatedAt?: string | null
}

export type ProjectUsageContributor = {
  employeeId: number
  employeeName: string
  seconds: number
}

export type ProjectUsageSnapshot = {
  usedSeconds: number
  employees: ProjectUsageContributor[]
}

// Budgets and the gauges on Log are cumulative, regardless of which calendar
// month is open. Supabase applies each task/budget's actual creation date.
export const CUMULATIVE_USAGE_RANGE = {
  start: '1900-01-01',
  end: '9999-12-31'
} as const

export function resolveOverallProjectUsage(
  authoritativeUsage: ProjectUsageSnapshot | null | undefined,
  reconstructedUsage: (ProjectUsageSnapshot & { ready: boolean }) | null | undefined
): ProjectUsageSnapshot | null {
  if (authoritativeUsage) return authoritativeUsage
  if (!reconstructedUsage?.ready) return null
  return {
    usedSeconds: reconstructedUsage.usedSeconds,
    employees: reconstructedUsage.employees
  }
}

export function mergeProjectUsageContributors(
  projectEmployees: ProjectUsageContributor[],
  sharedTaskEmployeeGroups: ProjectUsageContributor[][]
) {
  // Only disjoint task buckets can be added. A direct-project total may
  // overlap any subset of them; that union must happen before aggregation.
  if (projectEmployees.length && sharedTaskEmployeeGroups.some(group => group.length)) {
    throw Error('Project and shared usage require a report-level union.')
  }
  const sharedTaskTotals = new Map<number, ProjectUsageContributor>()
  if (projectEmployees.length) sharedTaskEmployeeGroups = [projectEmployees]
  for (const group of sharedTaskEmployeeGroups) {
    for (const employee of group) {
      const seconds = Number.isFinite(employee.seconds) ? Math.max(0, employee.seconds) : 0
      if (!seconds) continue
      const current = sharedTaskTotals.get(employee.employeeId)
      sharedTaskTotals.set(employee.employeeId, {
        employeeId: employee.employeeId,
        employeeName: employee.employeeName,
        seconds: (current?.seconds ?? 0) + seconds
      })
    }
  }

  return Array.from(sharedTaskTotals.values()).sort(
    (a, b) => b.seconds - a.seconds || a.employeeName.localeCompare(b.employeeName)
  )
}

export function replaceEmployeeEntriesWithLive<
  T extends { employeeId: string | null | undefined }
>(sharedEntries: T[], employeeId: string, liveEntries: T[]) {
  if (!employeeId) return sharedEntries
  return [
    ...sharedEntries.filter(entry => String(entry.employeeId ?? '') !== employeeId),
    ...liveEntries
  ]
}

function normalizeProjectKeyPart(value: string) {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

export function getSharedProjectKey(customer: string, project?: string | null) {
  const normalizedCustomer = customer.trim() || 'No customer'
  const normalizedProject = project?.trim() || normalizedCustomer
  return `${normalizeProjectKeyPart(normalizedCustomer)}\u0000${normalizeProjectKeyPart(normalizedProject)}`
}

/** The cap of a project, and the first day that counts in it by the rule of the database. '' when every day counts. */
export function projectCapOf(missions: SharedProjectCapSource[], customer: string, project?: string | null) {
  const key = getSharedProjectKey(customer, project)
  const set = missions.find(mission => (mission.projectCappedHours ?? 0) > 0 && getSharedProjectKey(mission.customerName, mission.projectName) === key)
  return set ? { minutes: Math.round(set.projectCappedHours! * 60), from: dayInIsrael(set.projectBudgetCreatedAt) } : null
}
export const getGlobalProjectCapMinutes = (missions: SharedProjectCapSource[], customer: string, project?: string | null) =>
  projectCapOf(missions, customer, project)?.minutes ?? 0

/** What is said of a cap that has less left than a report needs. */
export const capShort = (name: string, used: number, cap: number, needs: number) =>
  `${name} has ${used < cap ? clock(cap - used) : 'nothing'} left of its ${clock(cap)} cap and needs ${clock(needs)}.`

/** The hours that hold for a project. Somebody who did not set them can only read them, except a manager. */
export function hoursOfProject(all: SharedProjectHours[], customer: string, project: string | null | undefined, manager: boolean) {
  const key = getSharedProjectKey(customer, project)
  const set = all.find(item => getSharedProjectKey(item.customerName, item.projectName) === key)
  return set && { ...set, fixed: !set.mine && !manager }
}

const israelDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Jerusalem' })
/** The day in Israel of a moment that the database wrote, or '' when it says nothing. */
export function dayInIsrael(moment?: string | null) {
  const at = new Date(moment || NaN)
  return Number.isNaN(at.getTime()) ? '' : israelDay.format(at)
}
/** The first day whose hours count in a shared task, by the rule of the database. '' when every day counts. */
export const countsFrom = (task?: { shared?: boolean; createdAt?: string | null } | null) =>
  task?.shared ? dayInIsrael(task.createdAt) : ''
/** The task that the hours of this day count in: before its first day none, only the HRS task behind it. */
export const countedIn = <T extends { shared?: boolean; createdAt?: string | null }>(task: T | null | undefined, date: string) =>
  task && date >= countsFrom(task) ? task : null
/** What is said before a report of such an early day is saved. '' when its hours count. */
export function notCounted(starts: string | undefined, date: string) {
  return starts && date && date < starts ? 'not counted in the shared task, it starts ' + dayjs(starts).format(dayjs(starts).isSame(dayjs(), 'year') ? 'D MMM' : 'D MMM YYYY') : ''
}

/** What the team made of a task of this computer: the same id, or another one for the same Jira issue. */
export function teamTask<T extends { id: string; jiraIssueKey: string }>(team: T[], task: { id: string; jiraIssueKey: string }) {
  const issue = (item: { jiraIssueKey: string }) => item.jiraIssueKey.trim().toUpperCase()
  return team.find(item => item.id === task.id) ?? team.find(item => issue(item) === issue(task))
}

type Employee = Pick<SharedProjectSourceEntry, 'employeeId' | 'employee'>
export function employeeKey(entry: Employee) {
  return String(entry.employeeId ?? '').trim() || 'name:' + (entry.employee.trim() || 'Employee')
}

export function employeeLabels(entries: Employee[]) {
  const labels = new Map<string, string>()
  const counts = new Map<string, number>()
  for (const entry of entries) labels.set(employeeKey(entry), entry.employee.trim() || 'Employee')
  for (const name of labels.values()) counts.set(name, (counts.get(name) ?? 0) + 1)
  for (const [key, name] of labels) {
    if (counts.get(name)! > 1 && !key.startsWith('name:')) labels.set(key, name + ' #' + key)
  }
  return labels
}

function employeeSummary(key: string, labels: Map<string, string>) {
  return { employee: labels.get(key)!, employeeId: key.startsWith('name:') ? undefined : key }
}

export function aggregateSharedProjects(
  entries: SharedProjectSourceEntry[]
): SharedProjectSummary[] {
  const labels = employeeLabels(entries)
  const projects = new Map<
    string,
    {
      key: string
      customer: string
      rawCustomer: string
      project: string
      totalMinutes: number
      taskIds: Set<string>
      tasks: Map<string, number>
      employees: Map<string, { totalMinutes: number; tasks: Map<string, number> }>
    }
  >()

  for (const entry of entries) {
    if (!Number.isFinite(entry.minutes) || entry.minutes <= 0) continue
    const employee = employeeKey(entry)
    const rawCustomer = entry.rawCustomer?.trim() || entry.customer.trim() || 'No customer'
    const customer = entry.customer.trim() || rawCustomer
    const project = entry.project?.trim() || rawCustomer
    const task = entry.task.trim() || 'No task'
    const key = getSharedProjectKey(rawCustomer, project)
    const row =
      projects.get(key) ?? {
        key,
        customer,
        rawCustomer,
        project,
        totalMinutes: 0,
        taskIds: new Set<string>(),
        tasks: new Map<string, number>(),
        employees: new Map<string, { totalMinutes: number; tasks: Map<string, number> }>()
      }

    row.totalMinutes += entry.minutes
    if (entry.taskId) row.taskIds.add(String(entry.taskId))
    row.tasks.set(task, (row.tasks.get(task) ?? 0) + entry.minutes)
    const employeeRow = row.employees.get(employee) ?? {
      totalMinutes: 0,
      tasks: new Map<string, number>()
    }
    employeeRow.totalMinutes += entry.minutes
    employeeRow.tasks.set(task, (employeeRow.tasks.get(task) ?? 0) + entry.minutes)
    row.employees.set(employee, employeeRow)
    projects.set(key, row)
  }

  const toTaskTotals = (tasks: Map<string, number>) =>
    Array.from(tasks, ([task, totalMinutes]) => ({ task, totalMinutes })).sort(
      (a, b) => b.totalMinutes - a.totalMinutes || a.task.localeCompare(b.task)
    )

  return Array.from(projects.values())
    .map(row => ({
      key: row.key,
      customer: row.customer,
      rawCustomer: row.rawCustomer,
      project: row.project,
      totalMinutes: row.totalMinutes,
      taskIds: Array.from(row.taskIds),
      tasks: toTaskTotals(row.tasks),
      employees: Array.from(row.employees, ([employee, employeeRow]) => ({
        ...employeeSummary(employee, labels),
        totalMinutes: employeeRow.totalMinutes,
        tasks: toTaskTotals(employeeRow.tasks)
      })).sort((a, b) => b.totalMinutes - a.totalMinutes || a.employee.localeCompare(b.employee))
    }))
    .sort(
      (a, b) =>
        b.totalMinutes - a.totalMinutes ||
        a.customer.localeCompare(b.customer) ||
        a.project.localeCompare(b.project)
    )
}
