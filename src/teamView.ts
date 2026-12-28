import { weekday, workDays, type WorkDay } from './commitments'
import { missingHours } from './missingHours'
import { capPercent } from './projectUsage'
import { aggregateSharedProjects, employeeKey, employeeLabels, getGlobalProjectCapMinutes, getSharedProjectKey, type SharedProjectSummary } from './sharedProjects'
import type { ProjectMission } from './types/hrs'

// What the Team screen shows, as pure calculations: minutes over YYYY-MM-DD strings, and the caller supplies "today".
// HRS decides how many hours a person reported on a day. The synced rows know the project, the times and the comment;
// they are the list of the Projects view and of the export, and they describe the HRS hours where both agree.

/** One task of one day in the HRS employee report: no times and no comment. */
export type HoursEntry = { date: string; customer: string; task: string; milestone: string; minutes: number; taskId: string | null }
/** One report as the app synced it. customer is the name shown on this device, rawCustomer the real one. */
export type TeamRow = {
  date: string; employeeId?: string | null; employee: string; customer: string; rawCustomer: string; project: string; task: string
  minutes: number; fromTime: string; toTime: string; comment: string; taskId?: string | null
}
export type TeamPerson = { id: string; name: string }
/** People of the same name get their employee number after it, so nobody is mistaken for somebody else. */
export function distinctPeople(people: TeamPerson[]): TeamPerson[] {
  const names = employeeLabels(people.map(person => ({ employeeId: person.id, employee: person.name })))
  return people.map(person => ({ ...person, name: names.get(person.id) ?? person.name }))
}
export type TeamFilter = {
  /** The employee number, or '' for everybody. */
  person: string
  customer: string
  /** 'project:' + the project key, or 'task:' + the task name. */
  work: string
  internal: boolean
  shared: boolean
}
export const NO_FILTER: TeamFilter = { person: '', customer: '', work: '', internal: true, shared: false }

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const fold = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const dayOf = (date: string) => Number(date.slice(8, 10))
const monthOf = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1] ?? ''
const sum = (rows: { minutes: number }[]) => rows.reduce((total, row) => total + row.minutes, 0)
const group = <T>(rows: T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const at = key(row)
    const list = groups.get(at)
    if (list) list.push(row)
    else groups.set(at, [row])
  }
  return groups
}

/** Thu 24 Dec. */
export const dayLabel = (date: string) => `${WEEKDAYS[weekday(date)] ?? ''} ${dayOf(date)} ${monthOf(date)}`
/** A day that can be a year away, with its year when that is not the present one: Thu 2 Dec 2027. */
export const farDay = (date: string, today: string) => dayLabel(date) + (date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`)
/** 13, 17 Dec; from the fourth day on 13, 17, 18 +2. */
export function missingLabel(dates: string[]) {
  const days = dates.slice(0, 3).map(dayOf).join(', ')
  return !dates.length ? '' : dates.length > 3 ? `${days} +${dates.length - 3}` : `${days} ${monthOf(dates[0])}`
}

export type TeamDay = { date: string; state: 'done' | 'short' | 'missing' | 'today'; minutes: number; target: number }
export type PersonMonth = { days: TeamDay[]; missing: string[]; total: number; logged: Map<string, number> }

/**
 * One person's month. Only a finished workday without any entry is missing, whatever customer the screen shows.
 * Without `days` nobody knows which days are off, so only the hours are told.
 */
export function personMonth(month: string, today: string, days: WorkDay[] | null, holidays: string[], entries: HoursEntry[]): PersonMonth {
  const logged = new Map<string, number>()
  for (const entry of entries) {
    if (entry.date.startsWith(`${month}-`)) logged.set(entry.date, (logged.get(entry.date) ?? 0) + entry.minutes)
  }
  const total = Array.from(logged.values()).reduce((all, minutes) => all + minutes, 0)
  if (!days) return { missing: [], logged, total, days: [] }
  const gaps = missingHours(month, today, days, holidays, logged)
  const missing = gaps.empty.map(day => day.date)
  const states = new Map<string, TeamDay['state']>([
    ...gaps.empty.map(day => [day.date, 'missing'] as const),
    ...gaps.short.map(day => [day.date, 'short'] as const)
  ])
  return {
    missing,
    logged,
    total,
    days: workDays(month, days, holidays)
      .filter(day => day.date <= today)
      .map(({ date, minutes: target }) => {
        const minutes = logged.get(date) ?? 0
        return { date, target, minutes, state: states.get(date) ?? (minutes < target ? 'today' : 'done') }
      })
  }
}

/**
 * The calendar of everybody else, taken from the manager's own: HRS sends day targets for the signed-in person only.
 * A zero-hour day is a day off, unless most of the others worked on it: then it is only the manager who is off.
 */
export function teamCalendar(days: WorkDay[], others: ReadonlyMap<string, number>[]): WorkDay[] {
  return days.map(day => {
    if (day.minWorkLog !== 0 || day.isHoliday) return day
    const worked = others.filter(logged => logged.has(day.date)).length
    return worked * 2 > others.length ? { ...day, minWorkLog: undefined } : day
  })
}

export type Headline = { text: string; tone: 'bad' | 'plain' | 'muted'; note: string }
/** The first line of People. A person whose hours did not load is counted apart, never as missing and never as fine. */
export function teamHeadline(people: { missing: number; state: 'ready' | 'loading' | 'failed' }[], month: string, today: string, daysOffKnown = true): Headline {
  const count = (state: string) => people.filter(person => person.state === state).length
  const [ready, loading, failed] = [count('ready'), count('loading'), count('failed')]
  const missing = people.filter(person => person.state === 'ready' && person.missing > 0).length
  const notes = [loading ? `Checking ${people.length - loading} of ${people.length}…` : '', failed ? `${failed} could not be loaded` : ''].filter(Boolean)
  const note = notes.join(' · ')
  if (month > today.slice(0, 7)) return { text: 'This month has not started', tone: 'muted', note: failed ? note : '' }
  if (missing) return { text: `${missing} ${missing === 1 ? 'person has' : 'people have'} days without a report`, tone: 'bad', note }
  if (loading || !ready) return { text: note || 'Nobody to show', tone: 'muted', note: '' }
  if (!daysOffKnown) return { text: 'Days off are not known yet', tone: 'muted', note }
  if (failed) return { text: `${ready} of ${people.length} are up to date`, tone: 'plain', note }
  return { text: 'Everyone is up to date', tone: 'plain', note }
}

/**
 * The reports of one person as HRS has them, described by the synced rows where both agree: first task by task, then
 * by customer and day. Hours always come from HRS, so a row that was changed there is shown without its old details.
 */
export function personLines(person: TeamPerson, entries: HoursEntry[], rows: TeamRow[], shown: (customer: string) => string): TeamRow[] {
  const lines: TeamRow[] = []
  let left = entries.filter(entry => entry.minutes > 0)
  let details = rows.filter(row => row.employeeId === person.id && row.minutes > 0)
  const take = (entryKey: (entry: HoursEntry) => string, rowKey: (row: TeamRow) => string) => {
    const synced = group(details, rowKey)
    for (const [key, same] of group(left, entryKey)) {
      const found = key ? synced.get(key) : undefined
      if (!found || sum(found) !== sum(same)) continue
      lines.push(...found)
      left = left.filter(entry => !same.includes(entry))
      details = details.filter(row => !found.includes(row))
    }
  }
  take(entry => (entry.taskId ? `${entry.date} ${entry.taskId}` : ''), row => (row.taskId ? `${row.date} ${row.taskId}` : ''))
  take(entry => `${entry.date} ${fold(entry.customer)}`, row => `${row.date} ${fold(row.rawCustomer)}`)
  for (const entry of left) {
    const rawCustomer = entry.customer.trim() || 'No customer'
    const milestone = entry.milestone.trim()
    lines.push({
      date: entry.date, employeeId: person.id, employee: person.name, customer: shown(rawCustomer), rawCustomer,
      project: milestone && milestone !== '-' ? milestone : rawCustomer, task: entry.task.trim() || 'No task',
      minutes: entry.minutes, fromTime: '', toTime: '', comment: '', taskId: entry.taskId
    })
  }
  return lines.sort((a, b) => a.date.localeCompare(b.date) || a.fromTime.localeCompare(b.fromTime) || b.minutes - a.minutes)
}

export type CustomerHours = { key: string; customer: string; internal: boolean; minutes: number; projects: { key: string; project: string; minutes: number }[] }
/** Hours by customer, and by project inside each. */
export function hoursByCustomer(lines: TeamRow[], internal: (customer: string) => boolean): CustomerHours[] {
  return Array.from(group(lines, line => fold(line.rawCustomer)), ([key, own]) => ({
    key,
    customer: own[0].customer,
    internal: internal(own[0].rawCustomer),
    minutes: sum(own),
    projects: Array.from(group(own, line => getSharedProjectKey(line.rawCustomer, line.project)), ([projectKey, same]) => ({
      key: projectKey, project: same[0].project, minutes: sum(same)
    })).sort((a, b) => b.minutes - a.minutes || a.project.localeCompare(b.project))
  })).sort((a, b) => b.minutes - a.minutes || a.customer.localeCompare(b.customer))
}

export type TeamProject = SharedProjectSummary & { internal: boolean; shared: boolean }
/** One row per customer and project. A client project that two people or more reported on is shared. */
export function teamProjects(rows: TeamRow[], internal: (customer: string) => boolean): TeamProject[] {
  return aggregateSharedProjects(rows)
    .map(row => ({ ...row, internal: internal(row.rawCustomer), shared: row.employees.length > 1 && !internal(row.rawCustomer) }))
    .sort((a, b) => Number(a.internal) - Number(b.internal))
}

export const isFiltered = (filter: TeamFilter) => Boolean(filter.person || filter.customer || filter.work || !filter.internal || filter.shared)

/** The one filter of the screen and of the export. `shared` are the keys of the projects that are shared this month. */
export function teamFilter(filter: TeamFilter, shared: ReadonlySet<string>, internal: (customer: string) => boolean) {
  const customer = fold(filter.customer)
  return (row: Pick<TeamRow, 'employeeId' | 'employee' | 'rawCustomer' | 'project' | 'task'>) => {
    const key = getSharedProjectKey(row.rawCustomer, row.project)
    return (
      (!filter.person || employeeKey(row) === filter.person) &&
      (!customer || fold(row.rawCustomer) === customer) &&
      (!filter.work || filter.work === `project:${key}` || filter.work === `task:${fold(row.task)}`) &&
      (filter.internal || !internal(row.rawCustomer)) &&
      (!filter.shared || shared.has(key))
    )
  }
}

/**
 * Hours that HRS has and the synced rows do not, by person: they are missing in the Projects view and in the export.
 * Compared day by day, so a row that no longer exists in HRS cannot hide a missing one. With a filter only the hours
 * of its customer count; HRS knows no projects, so a chosen project stands for its customer.
 */
export function unsyncedHours(
  people: TeamPerson[],
  entriesOf: (id: string) => HoursEntry[] | undefined,
  rows: TeamRow[],
  filter: TeamFilter,
  internal: (customer: string) => boolean
) {
  const synced = new Map<string, number>()
  for (const row of rows) synced.set(`${row.employeeId} ${row.date}`, (synced.get(`${row.employeeId} ${row.date}`) ?? 0) + row.minutes)
  const customerKey = (customer: string) => getSharedProjectKey(customer).split('\u0000')[0]
  const customer = filter.customer ? customerKey(filter.customer) : filter.work.startsWith('project:') ? filter.work.slice(8).split('\u0000')[0] : ''
  const asked = (entry: HoursEntry) => (!customer || customerKey(entry.customer) === customer) && (filter.internal || !internal(entry.customer))
  return people.flatMap(person => {
    if (filter.person && filter.person !== person.id) return []
    let minutes = 0
    for (const [date, day] of group(entriesOf(person.id) ?? [], entry => entry.date)) {
      minutes += Math.min(sum(day.filter(asked)), Math.max(0, sum(day) - (synced.get(`${person.id} ${date}`) ?? 0)))
    }
    return minutes ? [{ ...person, minutes }] : []
  })
}

export type ProjectCap = { key: string; customer: string; project: string; minutes: number; /** The Israel day the counting starts, or ''. */ created: string }
const israelDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' })
/** The project caps the server enforces: those of live shared tasks. Task caps are never added up to a project cap. */
export function projectCaps(missions: ProjectMission[]): ProjectCap[] {
  const live = missions.filter(mission => mission.shared && !mission.archivedAt && mission.status !== 'archived')
  const caps = new Map<string, ProjectCap>()
  for (const mission of live) {
    const customer = mission.customerName.trim()
    const project = mission.projectName?.trim() || customer
    const key = getSharedProjectKey(customer, project)
    const minutes = caps.has(key) ? 0 : getGlobalProjectCapMinutes(live, customer, project)
    const created = mission.projectBudgetCreatedAt ? new Date(mission.projectBudgetCreatedAt) : null
    if (minutes > 0) caps.set(key, { key, customer, project, minutes, created: created && !Number.isNaN(created.valueOf()) ? israelDay.format(created) : '' })
  }
  return Array.from(caps.values())
}

export type TaskCap = { id: string; projectKey: string; name: string; used: number | null; percent: number | null; cap: { minutes: number } }
/** Live shared tasks that have a cap of their own, the fullest first. Like a project cap it counts everybody's hours of all time. */
export function taskCaps(missions: ProjectMission[], usedSeconds: (id: string) => number | undefined): TaskCap[] {
  return missions
    .filter(mission => mission.shared && !mission.archivedAt && mission.status !== 'archived' && (mission.cappedHours ?? 0) > 0)
    .map(mission => {
      const seconds = usedSeconds(mission.id)
      const minutes = Math.round((mission.cappedHours ?? 0) * 60)
      const used = seconds === undefined ? null : seconds / 60
      return { id: mission.id, projectKey: getSharedProjectKey(mission.customerName, mission.projectName), name: mission.name, used, percent: capPercent(used, minutes), cap: { minutes } }
    })
    .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1) || a.name.localeCompare(b.name))
}

/**
 * Which allocation account belongs to which HRS employee. Only the employee number counts, and only when exactly one
 * account has it; a name proves nothing. The manager's own account is known from the sign-in.
 */
export function matchAccounts(
  people: TeamPerson[],
  accounts: { id: string; employeeId?: string }[],
  own?: { employeeId: string; profileId: string } | null
) {
  const numbers = new Map(accounts.map(account => [account.id, account.employeeId?.trim() ?? '']))
  if (own && numbers.get(own.profileId) === '') numbers.set(own.profileId, own.employeeId)
  const byPerson = new Map<string, string>()
  for (const person of people) {
    const found = accounts.filter(account => numbers.get(account.id) === person.id)
    if (found.length === 1) byPerson.set(person.id, found[0].id)
  }
  const matched = new Set(byPerson.values())
  return { byPerson, rest: accounts.filter(account => !matched.has(account.id)).map(account => account.id) }
}
