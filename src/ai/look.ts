import { dayWords } from '../allocationDates'
import { monthsBetween, shiftDay } from '../capForecast'
import { clock } from '../clock'
import { weekday, workDays, type Commitment, type WorkDay } from '../commitments'
import { meetingKey, meetingsToReport, pastMidnight, type CalendarMeeting, type HrsReport } from '../meetingsToReport'
import { buildModel, goalsFor, monthEnd, monthShort, monthTitle, plural, projectNames, shareText, weekdayName } from '../monthModel'
import { recentMonths, type InsightMonth, type InsightRow } from '../personalInsights'
import { capPercent } from '../projectUsage'
import { getSharedProjectKey } from '../sharedProjects'
import type { Route } from '../smartLog'
import { fold, personLines, personMonth, projectCaps, taskCaps, teamCalendar, type HoursEntry, type TeamPerson, type TeamRow } from '../teamView'
import type { ProjectMission } from '../types/hrs'
import type { Query, Table } from './contract'
import { findName, hasWords, type Known } from './names'
import { against, isPeriod, NONE, periodName, periodOf, periods, spanOf, tabulate, when, within, type Column, type Group, type Span } from './tables'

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
  /** The team data knows this person as a manager. */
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

const AT_ONCE = 2, TEAM_MONTHS = 3
/** So many days are asked for their times: for a list of reports, and for meetings that look open. */
const LIST_DAYS = 7, OPEN_DAYS = 31
const SELF = /^(?:me|myself|i|אני|עצמי)$/i
type Place = { customer: string; project: string; task: string }
type Kind = keyof Place
const KINDS: Kind[] = ['customer', 'project', 'task']
/** One report. kind: a day whose only report has no length, or a workday without any. They count as days and nowhere else. */
type Line = Place & { date: string; from: string; to: string; minutes: number; comment: string; person: string; sort: InsightRow['category']; taskId?: number; meeting?: boolean; kind?: 'empty' | 'missing' }
type Day = { date: string; person: string; target: number; minutes: number; missing: number | null; reported: boolean; state: '' | 'missing' | 'short'; off: string }
type Meeting = { date: string; from: string; to: string; minutes: number; subject: string; customer: string; people: string[]; state: 'Reported' | 'To report' | 'Past midnight' | 'Later' }

const total = (items: { minutes: number }[]) => items.reduce((sum, item) => sum + item.minutes, 0)
const given = (names: string[]) => [...new Set(names.map(name => name.trim()).filter(Boolean))]
const several = (names: string[], most = 3) => names.slice(0, most).join(', ') + (names.length > most ? ` and ${names.length - most} more` : '')
const notLoaded = (names: string[]) => (names.length ? [`${several(names, 12)} did not load and ${names.length > 1 ? 'are' : 'is'} not counted.`] : [])
const nothing = (title: string, notes: string[]): Table => ({ title, head: [], rows: [], total: [], notes })

/** Computes one table for each question. It never throws. */
export async function lookUp(queries: Query[], source: LookSource): Promise<Table[]> {
  const read = reader(source)
  return Promise.all(queries.map(async query => {
    const table = await answer(query, source, read).catch(() => nothing('', ['This could not be looked up.']))
    return { ...table, notes: [...new Set([...(table.head.length && !table.rows.length ? ['None.'] : []), ...table.notes])] }
  }))
}

async function answer(q: Query, source: LookSource, read: Reader): Promise<Table> {
  if (q.about === 'caps') return caps(q, source, read)
  if (q.about === 'team' && q.only === 'toReport') return nothing('Meetings to report', ['Only your own calendar is known here.'])
  if (q.about === 'meetings' || q.only === 'toReport') return meetings(q, source, read)
  const team = q.about === 'team' || q.by === 'person' || q.people.some(name => !SELF.test(name.trim()))
  if (team && !source.team?.people.length) return nothing('Team', [source.manager ? 'The team is not available.' : 'Only a manager sees this.'])
  const narrowed = given([...q.customers, ...q.projects, ...q.tasks, q.words]).length > 0
  if (q.only || (q.about === 'days' && !narrowed)) return days(q, team, narrowed, source, read)
  return hours(q.about === 'days' && !q.by ? { ...q, by: 'day' } : q, team, source, read)
}
const isCompared = (q: Query) => Boolean(q.versusFrom || q.versusTo)
/** One time or two. For a team "always" is short, because every person and month is a request of its own. */
const spansOf = (q: Query, today: string, team = false) =>
  [[q.from, q.to], ...(isCompared(q) ? [[q.versusFrom, q.versusTo]] : [])].map(([from, to]) => spanOf(from, to, today, team && !from ? TEAM_MONTHS : undefined))
const titled = (what: string, spans: Span[], { by = '', names = '', words = '' }) =>
  `${what}${by && ` by ${by}`}${names && ` for ${names}`}${words && ` with "${words}"`}, ${spans.map(when).join(' and ')}`

// ---------- what is read ----------
/** A task that is reported by hours alone starts and ends at the same time in HRS. */
const isTimed = <T extends { from?: string | null; to?: string | null }>(report: T): report is T & { from: string; to: string } => Boolean(report.from && report.to && report.from !== report.to)
const NO_LINE: Omit<Line, 'date'> = { from: '', to: '', customer: '', project: '', task: '', minutes: 0, comment: '', person: '', sort: 'unknown' }
const lineOf = (row: InsightRow): Line => {
  const customer = row.customer.trim() || 'No customer'
  return {
    ...NO_LINE, date: row.date, customer, project: row.project.trim() || customer, task: row.task?.trim() || 'No task', taskId: row.taskId, minutes: row.minutes,
    ...(isTimed(row) ? { from: row.from, to: row.to } : {}), comment: row.comment?.trim() ?? '', sort: row.category, meeting: row.meeting
  }
}
/** lost: what did not load, in words. gone: the months of that. away: the people of that. */
type Got = { lost: string[]; gone: string[]; away: string[] }
type Found = Got & {
  lines: Line[]
  /** Asked for as well, but still to come. */
  later: Line[]
  months: InsightMonth[]
  /** The comments are known. */
  comments: boolean
}
type Reader = ReturnType<typeof reader>
/** Everything is read once for all questions of a sentence, two requests at a time as on the other screens. */
function reader(source: LookSource) {
  const waiting: (() => void)[] = [], kept = new Map<string, Promise<unknown>>()
  let running = 0
  async function turn<T>(job: () => Promise<T>) {
    if (running < AT_ONCE) running += 1
    else await new Promise<void>(go => waiting.push(go))
    try {
      return await job()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else running -= 1
    }
  }
  /** The value, or null when it did not load. */
  const once = <T>(key: unknown[], job: () => Promise<T>) => {
    const name = JSON.stringify(key)
    if (!kept.has(name)) kept.set(name, turn(job).catch(() => null))
    return kept.get(name) as Promise<T | null>
  }
  const month = (name: string) => once(['month', name], () => source.month(name)), day = (date: string) => once(['day', date], () => source.day(date))
  const used = (customer: string, project: string, days?: { start: string; end: string }) => once(['used', customer, project, days], () => source.used(customer, project, days))

  async function months(span: Span): Promise<Got & { months: InsightMonth[] }> {
    const names = monthsBetween(span.from, span.to), got = await Promise.all(names.map(month)), gone = names.filter((_, i) => !got[i])
    return { months: got.flatMap(data => data ?? []), gone, away: [], lost: notLoaded(gone.map(monthTitle)) }
  }
  async function own(span: Span): Promise<Found> {
    const found = await months(span), all = found.months.flatMap(data => data.rows).filter(row => row.minutes > 0).map(lineOf), worked = new Set(all.map(line => line.date))
    const empty = found.months.flatMap(data => data.reported ?? []).filter(date => !worked.has(date)).map((date): Line => ({ ...NO_LINE, date, kind: 'empty' }))
    return {
      ...found, comments: true, lines: [...all, ...empty].filter(line => within(span, line.date)),
      later: all.filter(line => line.date > span.to && line.date <= span.until)
    }
  }
  const openHolidays = (found: InsightMonth[]) => {
    const names = found.filter(data => data.holidaysKnown === false).map(data => monthTitle(data.month))
    return names.length ? [`The holidays of ${several(names, 12)} did not load, so one may count as a workday.`] : []
  }
  async function ownDays(span: Span): Promise<Got & { days: Day[] }> {
    const { months: found, ...got } = await months(span)
    return {
      ...got, lost: [...got.lost, ...openHolidays(found)],
      days: found.flatMap(data => daysOf(data, data.days, [...data.rows, ...(data.reported ?? []).map(date => ({ date, minutes: 0 }))], '', span, source.today))
    }
  }

  /** What HRS has for these people. Who did not load in full is left out. In the open month only through today, unless later days were asked for. */
  async function people(span: Span, who: TeamPerson[]) {
    const all = await Promise.all(who.map(async person => {
      const parts = await Promise.all(monthsBetween(span.from, span.to).map(name => {
        const last = source.today.startsWith(name) && span.to <= source.today ? source.today : monthEnd(name)
        return once(['hours', person.id, name, last], () => source.team!.hours(person.id, `${name}-01`, last))
      }))
      return { person, entries: parts.flatMap(part => part ?? []), whole: parts.every(Boolean) }
    }))
    return { here: all.filter(({ whole }) => whole), away: all.filter(({ whole }) => !whole).map(({ person }) => person.name) }
  }
  async function team(span: Span, who: TeamPerson[]): Promise<Found> {
    const { here, away } = await people(span, who), names = monthsBetween(span.from, span.to)
    const synced = await Promise.all(names.map(name => once(['rows', name], () => source.team!.rows(name)))), without = names.filter((_, i) => !synced[i])
    return {
      later: [], months: [], gone: [], away, comments: !without.length,
      lost: [...notLoaded(away), ...(without.length ? [`The projects, times and comments of ${several(without.map(monthTitle))} did not load.`] : [])],
      lines: here.flatMap(({ person, entries }) => personLines(person, entries, synced.flatMap(rows => rows ?? []), source.shown).map((row): Line => ({
        ...NO_LINE, date: row.date, from: row.fromTime, to: row.toTime, customer: row.rawCustomer, project: row.project, task: row.task, minutes: row.minutes, comment: row.comment, person: person.name
      }))).filter(line => within(span, line.date))
    }
  }
  /** The workdays of colleagues, by the calendar of the manager as in Team. */
  async function teamDays(span: Span, who: TeamPerson[]): Promise<Got & { days: Day[] }> {
    const { self, people: all } = source.team!, { months: found, lost, gone } = await months(span)
    // On a day off of the manager the others show whether it is one for the team, so then everybody's hours are needed.
    const unsure = found.some(({ days: calendar }) => calendar.some(day => day.minWorkLog === 0 && !day.isHoliday && weekday(day.date) <= 4))
    const got = await people(span, unsure ? all : who), { here } = got, asked = new Set(who.map(({ id }) => id)), away = got.away.filter(name => who.some(person => person.name === name))
    const logged = here.filter(({ person }) => person.id !== self).map(({ entries }) => new Map(entries.map(entry => [entry.date, entry.minutes])))
    return {
      gone, away, lost: [...lost, ...openHolidays(found), ...notLoaded(away)],
      days: found.flatMap(data => {
        const shared = teamCalendar(data.days, logged)
        return here.filter(({ person }) => asked.has(person.id)).flatMap(({ person, entries }) => daysOf(data, person.id === self ? data.days : shared, entries, person.name, span, source.today))
      })
    }
  }
  return { month, months, day, own, team, ownDays, teamDays, used }
}

/** Every day of a month in this time with its target. Only a workday that is over can be missing. */
function daysOf(data: InsightMonth, calendar: WorkDay[], entries: { date: string; minutes: number }[], person: string, span: Span, today: string): Day[] {
  const { logged, days: due } = personMonth(data.month, today, calendar, data.holidays, entries.map(({ date, minutes }) => ({ date, minutes, customer: '', task: '', milestone: '', taskId: null })))
  const states = new Map(due.map(day => [day.date, day.state])), targets = new Map(workDays(data.month, calendar, data.holidays).map(day => [day.date, day.minutes]))
  const closed = new Set([...data.holidays, ...calendar.filter(day => day.isHoliday).map(day => day.date)]), out: Day[] = []
  for (let date = `${data.month}-01`; date <= monthEnd(data.month); date = shiftDay(date, 1)) {
    if (!within(span, date)) continue
    const target = targets.get(date) ?? 0, minutes = logged.get(date) ?? 0, found = states.get(date), state = found === 'missing' || found === 'short' ? found : ''
    out.push({
      date, person, target, minutes, state, reported: logged.has(date), missing: date < today ? (state ? target - minutes : 0) : null,
      off: target ? '' : weekday(date) > 4 ? 'Weekend' : closed.has(date) ? 'Holiday' : 'Day off'
    })
  }
  return out
}

// ---------- whom and what it is about ----------
const keyOf: Record<Kind, (place: Place) => string> = {
  customer: ({ customer }) => fold(customer),
  project: ({ customer, project }) => getSharedProjectKey(customer, project),
  task: ({ customer, project, task }) => `${getSharedProjectKey(customer, project)}\u0000${fold(task)}`
}
const placeName = ({ customer, project }: Place, { shown }: LookSource) => projectNames(customer, project, shown).join(' / ')
/** Every customer, project and task that is known here: from the reports, and from the tasks that can be reported on. */
function placesOf(lines: Line[], routes: Route[]) {
  const all = [...lines.filter(line => !line.kind), ...routes.map(route => ({ customer: route.customerName, project: route.projectName, task: route.name }))]
  return [...new Map(all.map(({ customer, project, task }) => { const place = { customer, project, task }; return [keyOf.task(place), place] })).values()]
}
function knownAs(kind: Kind, places: Place[], source: LookSource): Known[] {
  const { shown, routes } = source, nicknames = new Map(kind === 'customer' ? routes.map(route => [route.customerName, given([route.alias, ...(route.learnedAliases ?? [])])]) : [])
  const first = new Map<string, Place>()
  for (const place of places) if (place[kind] && !first.has(keyOf[kind](place))) first.set(keyOf[kind](place), place)
  return Array.from(first, ([key, place]) => {
    const { customer, project, task } = place
    if (kind === 'customer') return { key, label: shown(customer), ways: [customer, shown(customer), ...(nicknames.get(customer) ?? [])] }
    if (kind === 'project') return { key, label: placeName(place, source), ways: [project], beside: [customer, shown(customer)] }
    return { key, label: task, ways: [task], beside: [project, customer, shown(customer)] }
  })
}
/** The same customers in the form in which Smart Log reads their names. */
function routesOf(places: Place[], { shown, routes }: LookSource): Route[] {
  const nicknames = new Map(routes.map(route => [route.customerName, route.learnedAliases])), first = new Map<string, string>()
  return places.map(({ customer, project, task }) => {
    if (!first.has(fold(customer))) first.set(fold(customer), customer)
    return { id: '', taskId: 0, taskValue: '', issue: '', label: '', name: task, projectName: project, customerName: first.get(fold(customer))!, alias: shown(customer), learnedAliases: nicknames.get(customer) }
  })
}

type Choice = {
  fits: (line: Line) => boolean
  /** What is left of all places. null: nothing was named. */
  places: Place[] | null
  /** The names for the title, and what they are. Several of them are shown one by one. */
  names: string
  kind: Kind | ''
  several: boolean
  narrowed: boolean
  /** A name fits nobody, so nothing is shown. */
  none: boolean
  notes: string[]
}
/** The customers, projects and tasks of a question. A name in the wrong list still finds its own. */
function choose(q: Query, lines: Line[], source: LookSource): Choice {
  const said = hasWords(q.words), choice: Choice = { fits: line => said(line.comment), places: null, names: '', kind: '', several: false, narrowed: Boolean(q.words.trim()), none: false, notes: [] }
  const titles: string[] = []
  let left = placesOf(lines, source.routes)
  for (const kind of KINDS) {
    const asked = given(q[`${kind}s`]), hits: { kind: Kind; one: Known }[] = []
    if (!asked.length) continue
    for (const name of asked) {
      let as = kind, found: Known[] = [], close: Known[] = []
      for (as of [kind, ...KINDS.filter(other => other !== kind)]) {
        const got = findName(name, knownAs(as, left, source), as === 'customer' ? routesOf(left, source) : undefined)
        if (!close.length) close = got.close
        found = got.hits
        if (found.length) break
      }
      const labels = given((found.length ? found : close).map(({ label }) => label))
      if (!found.length) choice.notes.push(`"${name}" fits no ${kind}${titles.length ? ` of ${titles.join(' · ')}` : ''}.${labels.length ? ` Closest: ${several(labels)}.` : ''}`)
      else if (labels.length > 1) choice.notes.push(`"${name}" fits ${labels.length} ${as}s: ${several(labels, 5)}.`)
      hits.push(...found.map(one => ({ kind: as, one })))
    }
    if (!hits.length) return { ...choice, narrowed: true, none: true }
    left = left.filter(place => hits.some(hit => keyOf[hit.kind](place) === hit.one.key))
    const labels = given(hits.map(({ one }) => one.label))
    // "Orchid Bank / Payments" names the customer already.
    if (hits.every(hit => hit.kind === 'project')) titles.length = 0
    titles.push(several(labels))
    Object.assign(choice, { kind: hits[0].kind, several: labels.length > 1 })
  }
  if (!titles.length) return choice
  const inside = new Set(left.map(keyOf.task))
  return { ...choice, places: left, names: titles.join(' · '), narrowed: true, fits: line => !line.kind && inside.has(keyOf.task(line)) && said(line.comment) }
}
/** The people of a team question: those who are named, or everybody. */
function persons(q: Query, team: LookSource['team']) {
  const asked = given(q.people), notes: string[] = [], who = new Set<string>()
  if (!team || !asked.length) return { people: team?.people ?? [], names: '', none: false, notes }
  const known = team.people.map(({ id, name }): Known => ({ key: id, label: name, ways: [name] }))
  for (const name of asked) {
    const { hits, close } = SELF.test(name) ? { hits: known.filter(({ key }) => key === team.self), close: [] } : findName(name, known)
    if (hits.length > 1) notes.push(`"${name}" fits ${hits.length} people: ${several(hits.map(({ label }) => label), 5)}.`)
    if (!hits.length) notes.push(`"${name}" fits nobody in the team.${close.length ? ` Closest: ${several(close.map(({ label }) => label))}.` : ''}`)
    for (const { key } of hits) who.add(key)
  }
  const people = team.people.filter(({ id }) => who.has(id))
  return { people, names: several(people.map(({ name }) => name)), none: !people.length, notes }
}

// ---------- hours ----------
const HOURS: Column<{ minutes: number }> = { head: 'Hours', value: total, text: clock }
const SHARE: Column<{ minutes: number }> = { head: 'Share', value: total, text: shareText, part: true }
const REPORTS: Column<Line> = { head: 'Reports', value: lines => lines.filter(line => !line.kind).length, text: String }
const dayCount = (lines: Line[]) => new Set(lines.filter(line => line.kind !== 'missing').map(line => line.date)).size
const DAYS: Column<Line> = { head: 'Days', value: dayCount, text: String }
const PER_DAY: Column<Line> = { head: 'Per day', value: lines => (dayCount(lines) ? total(lines) / dayCount(lines) : null), text: clock }
const PEOPLE: Column<Line> = { head: 'People', value: lines => new Set(lines.map(line => line.person)).size, text: String }
const DAYS_MISSING: Column<Line> = { head: 'Days missing', value: lines => lines.filter(line => line.kind === 'missing').length, text: String }

type By = Exclude<Query['by'], ''>
const HEADS: Record<By, string[]> = {
  customer: ['Customer'], project: ['Project'], task: ['Task', 'Project'], person: ['Person'], day: ['Day'], week: ['Week'], month: ['Month'], weekday: ['Weekday']
}
const inTime = (by: string) => isPeriod(by) || by === 'weekday'
/** The groups by their key: in the order of time, or as they come. A week or a month without anything is there, too, but not one that did not load. */
function split<T extends { date: string }>(by: By, items: T[], span: Span, gone: string[], today: string, name: (item: T) => { key: string; cells: string[] }) {
  const groups = new Map<string, Group<T>>()
  if (isPeriod(by)) for (const [key, part] of periods(by, span, gone)) groups.set(key, { cells: [periodName(by, part, today)], items: [] })
  if (by === 'weekday') for (let day = 0; day < 7; day += 1) groups.set(String(day), { cells: [weekdayName(day)], items: [] })
  for (const item of items) {
    const { key, cells } = isPeriod(by) ? { key: periodOf(by, item.date), cells: [] } : by === 'weekday' ? { key: String(weekday(item.date)), cells: [] } : name(item)
    const group = groups.get(key)
    if (group) group.items.push(item)
    else groups.set(key, { cells, items: [item] })
  }
  return groups
}
/** Groups in time stay in their order, without empty days. The others begin with the most hours. */
function inOrder<T extends { minutes: number }>(by: By, groups: Group<T>[]) {
  if (inTime(by)) return groups.filter(({ items }) => items.length || by === 'week' || by === 'month')
  return groups.sort((a, b) => total(b.items) - total(a.items) || a.cells[0].localeCompare(b.cells[0]))
}

async function hours(q: Query, team: boolean, source: LookSource, read: Reader): Promise<Table> {
  const { today, shown } = source, spans = spansOf(q, today, team), who = persons(q, team ? source.team : null), words = q.words.trim()
  const got = await Promise.all(spans.map(span => (team ? read.team(span, who.people) : read.own(span))))
  const choice = choose(q, got.flatMap(({ lines }) => lines), source), list = q.list && spans.length === 1
  const by = q.by || (choice.several ? choice.kind : team ? 'person' : '')
  const title = titled(`${team ? 'Team ' : ''}${list ? 'reports' : 'hours'}`.replace(/^./, letter => letter.toUpperCase()), spans, { by: list ? '' : by, names: given([who.names, choice.names]).join(' · '), words })
  const notes = [...who.notes, ...choice.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost)], here = present(got)
  if (who.none || choice.none || isLost(spans, got, team ? who.people : null) || (words && got.some(({ comments }) => !comments))) return nothing(title, notes)
  const lines = got.map(found => found.lines.filter(line => here(line) && choice.fits(line))), later = total(got[0].later.filter(choice.fits))
  if (later) notes.push(`${clock(later)} more reported for later days.`)
  if (words && !lines.some(found => found.length)) {
    const { hits } = findName(words, knownAs('task', placesOf(got.flatMap(found => found.lines), source.routes), source))
    notes.push(`No comment has "${words}".${hits.length ? ` Tasks with this name: ${several(given(hits.map(({ label }) => label)))}.` : ''}`)
  }

  if (list) {
    const all = lines[0].filter(line => !line.kind), rows = (team ? all : await timedLines(all, read)).sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from) || a.person.localeCompare(b.person))
    const timed = rows.some(line => line.from)
    return tabulate({
      title, notes, newest: true, first: plural(rows.length, 'report'), columns: [HOURS], heads: ['Day', ...(timed ? ['Time'] : []), ...(team ? ['Person'] : []), 'Project', 'Task', 'Comment'],
      groups: rows.map(line => ({
        items: [line], cells: [dayWords(line.date, today), ...(timed ? [line.from && `${line.from}–${line.to}`] : []), ...(team ? [line.person] : []), placeName(line, source), line.task, brief(line.comment)]
      }))
    })
  }

  const name = (line: Line) =>
    by === 'person' ? { key: line.person, cells: [line.person] } : by === 'customer' ? { key: keyOf.customer(line), cells: [shown(line.customer)] }
    : by === 'project' ? { key: keyOf.project(line), cells: [placeName(line, source)] } : { key: keyOf.task(line), cells: [line.task, placeName(line, source)] }
  // A day without any length of work is a day of the month, but of no customer.
  const groupsOf = (found: Line[], span: Span, gone: string[]) =>
    (by ? split(by, inTime(by) || by === 'person' ? found : found.filter(line => !line.kind), span, gone, today, name) : new Map([['', { cells: [], items: found }]]))
  if (spans.length > 1) {
    const whole = got.map(({ gone }) => !gone.length)
    if (!team && whole.every(Boolean)) notes.push(...workdayNotes(spans, got.map(({ months }) => months), choice.fits, today))
    return versus(title, by, spans, lines.map((found, i) => groupsOf(found, spans[i], [])), whole, notes)
  }

  const [found] = lines, [span] = spans
  // What was asked for by its name is a part of all hours of that time. Inside another grouping it is all there is.
  const part = choice.narrowed && (!q.by || q.by === choice.kind), share = part ? { ...SHARE, head: 'Of all hours' } : SHARE, base = part ? got[0].lines : undefined
  if (team && by === 'person') {
    // Of somebody who was asked for by name nobody knows here which part of everybody's hours it is.
    const columns: Column<Line>[] = who.names ? [HOURS, DAYS] : [HOURS, SHARE, DAYS]
    if (choice.narrowed) return tabulate<Line>({ title, notes, columns, heads: HEADS.person, groups: inOrder(by, [...groupsOf(found, span, []).values()]) })
    // Everybody is there, also without any report: the missing days say so.
    const { days: all, gone, lost } = await read.teamDays(span, who.people), gaps = all.filter(day => day.state === 'missing').map(({ date, person }): Line => ({ ...NO_LINE, date, person, kind: 'missing' }))
    notes.push(...(gone.length ? ['Missing days are not known, because the calendar did not load.'] : lost))
    const groups = groupsOf([...found, ...gaps], span, [])
    for (const person of who.people) if (here({ person: person.name }) && !groups.has(person.name)) groups.set(person.name, { cells: [person.name], items: [] })
    return tabulate<Line>({ title, notes, columns: gone.length ? columns : [...columns, DAYS_MISSING], heads: HEADS.person, groups: inOrder(by, [...groups.values()]) })
  }
  if (team) return tabulate<Line>({
    title, notes, base, newest: isPeriod(by), heads: HEADS[by as By], columns: [HOURS, share, ...(who.people.length > 1 ? [PEOPLE] : []), DAYS], groups: inOrder(by as By, [...groupsOf(found, span, []).values()])
  })
  const columns = [HOURS, share, REPORTS, DAYS, PER_DAY]
  if (!by && !choice.narrowed) {
    const inMeetings = total(found.filter(line => line.meeting))
    if (inMeetings) notes.push(`${got[0].months.every(data => data.calendar) ? '' : 'At least '}${clock(inMeetings)} of it in meetings.`)
    const sorts = ([['client', 'Customers'], ['internal', 'Internal'], ['unknown', 'Unknown']] as const).map(([sort, label]) => ({ cells: [label], items: found.filter(line => line.sort === sort && !line.kind) }))
    return tabulate<Line>({ title, notes, columns, heads: [''], all: found, groups: sorts.filter(({ items }, i) => i < 2 || items.length) })
  }
  return tabulate<Line>({
    title, notes, base, newest: isPeriod(by), heads: by ? HEADS[by] : [choice.kind ? choice.kind[0].toUpperCase() + choice.kind.slice(1) : ''],
    columns: by === 'day' ? columns.slice(0, 3) : !by || inTime(by) ? columns : columns.slice(0, 4),
    groups: by ? inOrder(by, [...groupsOf(found, span, got[0].gone).values()]) : [{ cells: [choice.names || `"${words}"`], items: found }]
  })
}
/** The reports of a few days with the times that a month lacks. */
async function timedLines(lines: Line[], read: Reader) {
  const dates = given(lines.filter(line => !line.from).map(line => line.date))
  if (dates.length > LIST_DAYS) return lines
  const days = new Map(await Promise.all(dates.map(async (date): Promise<[string, HrsReport[]]> => [date, [...((await read.day(date)) ?? [])]])))
  return lines.map(line => {
    const left = days.get(line.date) ?? [], at = line.from ? -1 : left.findIndex(report => report.taskId === line.taskId && report.minutes === line.minutes && report.comment === line.comment)
    const [found] = at < 0 ? [] : left.splice(at, 1)
    return found && isTimed(found) ? { ...line, from: found.from, to: found.to } : line
  })
}
/** Who did not load for one of two times is left out of both. */
const present = (got: Got[]) => { const away = new Set(got.flatMap(found => found.away)); return ({ person }: { person: string }) => !away.has(person) }
/** Nothing at all loaded, so there is no number to show. */
const isLost = (spans: Span[], got: Got[], people: TeamPerson[] | null) =>
  got.every(({ gone }, i) => gone.length === monthsBetween(spans[i].from, spans[i].to).length) || Boolean(people?.every(({ name }) => !present(got)({ person: name })))
const brief = (comment: string) => (comment.length > 160 ? `${comment.slice(0, 159).trimEnd()}…` : comment)

const comparedHead = (first: string[], spans: Span[]) => [...first, ...spans.map(when), 'Difference', 'Percent']
/** Two times as a whole, a row for each number. A time that did not load in full is not compared. */
const measured = <T>(title: string, notes: string[], spans: Span[], columns: Column<T>[], items: T[][], whole: boolean[]): Table => ({
  title, notes, head: comparedHead([''], spans), total: [],
  rows: columns.map(({ head, value, text }) => [head, ...against(whole[0] ? value(items[0]) : null, whole[1] ? value(items[1]) : null, number => text(number, number))])
})
/** Two times side by side: each customer with itself, and the first week with the first week. */
function versus(title: string, by: Query['by'], spans: Span[], groups: Map<string, Group<Line>>[], whole: boolean[], notes: string[]): Table {
  const all = groups.map(found => [...found.values()].flatMap(({ items }) => items))
  if (!by) return measured(title, notes, spans, [HOURS, REPORTS, DAYS, PER_DAY], all, whole)
  const keys = isPeriod(by) ? Array.from({ length: Math.max(...groups.map(found => found.size)) }, (_, i) => groups.map(found => [...found.keys()][i] ?? '')) : [...new Set(groups.flatMap(found => [...found.keys()]))].map(key => [key, key])
  const pairs = keys.map(pair => pair.map((key, i) => groups[i].get(key))).filter(pair => pair.some(group => group?.items.length)).map(pair => ({
    cells: isPeriod(by) ? [pair.map(group => group?.cells[0] ?? NONE).join(' / ')] : pair.find(Boolean)!.cells, items: pair.map(group => group?.items ?? [])
  }))
  if (!inTime(by)) pairs.sort((a, b) => total(b.items[0]) - total(a.items[0]) || total(b.items[1]) - total(a.items[1]))
  const row = ([now, then]: Line[][]) => against(whole[0] ? total(now) : null, whole[1] ? total(then) : null, clock)
  const table = tabulate<Line[]>({ title, notes, heads: HEADS[by], columns: [], newest: isPeriod(by), groups: pairs.map(({ cells, items }) => ({ cells: [...cells, ...row(items)], items })) })
  return { ...table, head: comparedHead(HEADS[by], spans), total: pairs.length > 1 ? ['Total', ...HEADS[by].slice(1).map(() => ''), ...row(all)] : [] }
}
/** What makes two times hard to compare. For the open month and a whole earlier one also the hours at the same point, which is what My month compares. */
function workdayNotes(spans: Span[], months: InsightMonth[][], fits: (line: Line) => boolean, today: string) {
  const [first, second] = spans.map((span, i) => months[i].flatMap(data => workDays(data.month, data.days, data.holidays)).filter(({ date }) => within(span, date)).length)
  if (first === second) return []
  const notes = [`${when(spans[0])} has ${plural(first, 'workday')}, ${when(spans[1])} has ${second}.`]
  const open = spans.findIndex(({ from, to }) => from === `${today.slice(0, 7)}-01` && to === today), before = spans[1 - open], [now] = months[open] ?? [], [then] = months[1 - open] ?? []
  if (!now || !then || then.month >= now.month || before.from !== `${then.month}-01` || before.to !== monthEnd(then.month)) return notes
  const { like } = buildModel([then.month, now.month], { [then.month]: { state: 'ready', data: then }, [now.month]: { state: 'ready', data: now } }, today).views[0]
  if (like?.basis === 'matched') notes.push(`At the same point, after ${plural(like.workdays, 'workday')} (${when({ from: before.from, to: like.through })}): ${clock(total(like.rows.filter(row => row.minutes > 0).map(lineOf).filter(fits)))}.`)
  return notes
}

// ---------- days ----------
const WORKDAYS: Column<Day> = { head: 'Workdays', value: list => list.filter(day => day.target > 0).length, text: String }
const COUNT: Column<Day> = { head: 'Days', value: list => list.length, text: String }
const NO_REPORT: Column<Day> = { head: 'Days missing', value: list => list.filter(day => day.state === 'missing').length, text: String }
const TARGET: Column<Day> = { head: 'Target', value: list => list.reduce((sum, day) => sum + day.target, 0), text: clock }
const REPORTED: Column<Day> = { head: 'Reported', value: total, text: clock }
/** Of a day that is not over nobody knows it yet. */
const MISSING: Column<Day> = { head: 'Missing', text: clock, value: list => (list.length && list.every(day => day.missing === null) ? null : list.reduce((sum, day) => sum + (day.missing ?? 0), 0)) }
const OVER: Column<Day> = { head: 'Over', value: list => list.reduce((sum, day) => sum + Math.max(0, day.minutes - day.target), 0), text: clock }
type Only = '' | 'missing' | 'short' | 'gaps' | 'over' | 'off'
const ONLY: Record<Only, { title: string; test: (day: Day) => boolean; columns: Column<Day>[] }> = {
  '': { title: 'Days', test: day => day.target > 0 || day.reported, columns: [TARGET, REPORTED, MISSING] },
  missing: { title: 'Days without a report', test: day => day.state === 'missing', columns: [TARGET, REPORTED, MISSING] },
  short: { title: 'Days with too few hours', test: day => day.state === 'short', columns: [TARGET, REPORTED, MISSING] },
  gaps: { title: 'Days that miss hours', test: day => day.state !== '', columns: [TARGET, REPORTED, MISSING] },
  over: { title: 'Days over the target', test: day => day.minutes > day.target, columns: [TARGET, REPORTED, OVER] },
  off: { title: 'Days off', test: day => !day.target, columns: [REPORTED] }
}
/** 13, 17 Dec, 3 Jan */
const shortDates = (list: Day[]) => list.map(({ date }, i) => `${Number(date.slice(8))}${list[i + 1]?.date.slice(0, 7) === date.slice(0, 7) ? '' : ` ${monthShort(date)}`}`).join(', ')

async function days(q: Query, team: boolean, narrowed: boolean, source: LookSource, read: Reader): Promise<Table> {
  const { today } = source, only = q.only as Only, { title: what, test, columns } = ONLY[only], spans = spansOf(q, today, team), who = persons(q, team ? source.team : null)
  const by = q.by === 'week' || q.by === 'month' || q.by === 'weekday' ? q.by : team && q.by !== 'day' && !q.list ? 'person' : ''
  const title = titled(what, spans, { by: spans.length > 1 ? '' : by, names: who.names || (team ? 'the team' : '') })
  if (who.none) return nothing(title, who.notes)
  const got = await Promise.all(spans.map(span => (team ? read.teamDays(span, who.people) : read.ownDays(span)))), here = present(got), found = got.map(({ days: all }) => all.filter(day => here(day) && test(day)))
  const notes = [...who.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost), ...(narrowed ? ['These are whole days, whatever the customer.'] : [])]
  if (isLost(spans, got, team ? who.people : null)) return nothing(title, notes)
  if (spans.length > 1) return measured(title, notes, spans, only ? [COUNT, ...columns] : [WORKDAYS, ...columns, NO_REPORT], found, got.map(({ gone }) => !gone.length))

  const [span] = spans, list = found[0].sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person))
  if (only !== 'over' && only !== 'off') notes.push(...besides(only, got[0].days, today))
  if (span.until && !team && !only) notes.push(...(await toCome(span, read, today)))
  if (by) {
    const groups = [...split(by, list, span, got[0].gone, today, ({ person }) => ({ key: person, cells: [person] })).values()].filter(({ items }) => items.length || isPeriod(by))
    const dated = by === 'person' && only !== '', most = (group: Group<Day>) => (dated ? group.items.length : 0)
    if (by === 'person') groups.sort((a, b) => most(b) - most(a) || a.cells[0].localeCompare(b.cells[0]))
    return tabulate<Day>({
      title, notes, newest: isPeriod(by), heads: [...HEADS[by], ...(dated ? ['Dates'] : [])], columns: [only ? COUNT : WORKDAYS, ...columns],
      groups: dated ? groups.map(({ cells, items }) => ({ cells: [...cells, shortDates(items)], items })) : groups
    })
  }
  const work = list.filter(day => day.target > 0).length, extra = list.length - work
  return tabulate<Day>({
    title, notes, columns, newest: true, heads: ['Day', ...(team ? ['Person'] : []), ...(only === 'off' ? ['Kind'] : [])],
    first: only ? plural(list.length, 'day') : `${plural(work, 'workday')}${extra ? `, ${plural(extra, 'day')} off` : ''}`,
    groups: list.map(day => ({ items: [day], cells: [dayWords(day.date, today), ...(team ? [day.person] : []), ...(only === 'off' ? [day.off] : [])] }))
  })
}
/** What the list leaves out although somebody could take it for all that is missing. */
function besides(only: Only, all: Day[], today: string) {
  const other = only === 'missing' ? 'short' : only === 'short' ? 'missing' : null, left = other ? all.filter(ONLY[other].test) : []
  return [
    ...(left.length ? [`Besides, ${plural(left.length, 'day')} ${other === 'short' ? 'with too few hours' : 'without a report'}: ${clock(MISSING.value(left) ?? 0)} missing.`] : []),
    ...(all.some(day => day.date === today && day.target > day.minutes) ? ['Today is not over, so it is not missing.'] : [])
  ]
}
async function toCome({ to, until }: Span, read: Reader, today: string) {
  const { days: ahead } = await read.ownDays({ from: shiftDay(to, 1), to: until, until: '', notes: [] }), work = ahead.filter(day => day.target > 0), later = total(ahead)
  return [
    ...(work.length ? [`Still to come through ${dayWords(until, today)}: ${plural(work.length, 'workday')}, ${clock(total(work.map(day => ({ minutes: day.target }))))}.`] : []),
    ...(later ? [`${clock(later)} more reported for later days.`] : [])
  ]
}

// ---------- meetings ----------
const MEETINGS: Column<Meeting> = { head: 'Meetings', value: list => list.length, text: String }
const TO_REPORT: Column<Meeting> = { head: 'To report', value: list => list.filter(meeting => meeting.state === 'To report').length, text: String }

async function meetings(q: Query, source: LookSource, read: Reader): Promise<Table> {
  const { today, shown } = source, spans = spansOf(q, today), open = q.only === 'toReport', list = spans.length === 1 && (q.list || (open && !q.by))
  const got = await Promise.all(spans.map(async span => {
    const whole = { ...span, to: span.until || span.to }, { months, lost, gone } = await read.months(whole), { found, unsure } = await calendars(months, whole, source, read)
    const unknown = months.filter((_, i) => !found[i]).map(({ month }) => month)
    return {
      away: [], gone: [...gone, ...unknown], found: found.flatMap(list => list ?? []),
      lost: [
        ...lost, ...(unknown.length ? [`The calendar of ${several(unknown.map(monthTitle), 12)} was never synced.`] : []),
        ...(unsure ? [`Without the times of ${plural(unsure, 'day')}, a meeting that was reported in other words counts as open.`] : [])
      ]
    }
  }))
  const choice = chooseMeetings(q, got.flatMap(({ found }) => found), source), by = q.by === 'project' || q.by === 'task' ? 'customer' : q.by
  const title = titled(open ? 'Meetings to report' : 'Meetings', spans, { by: list ? '' : by, names: choice.names, words: q.words.trim() })
  const notes = [...choice.notes, ...spans.flatMap(span => span.notes), ...got.flatMap(({ lost }) => lost)]
  if (choice.none || isLost(spans.map(span => ({ ...span, to: span.until || span.to })), got, null)) return nothing(title, notes)
  const kept = got.map(({ found }) => found.filter(meeting => choice.fits(meeting) && (!open || meeting.state === 'To report')))
  // In sums, what is still to come is only named, unless the question is about nothing else.
  const later = spans[0].from > today ? [] : kept[0].filter(meeting => meeting.state === 'Later')
  if (later.length) notes.push(`${later.length} ${list ? 'of them' : 'more'} ${later.length > 1 ? 'are' : 'is'} still to come: ${clock(total(later))}.`)
  if (list) return tabulate<Meeting>({
    title, notes, newest: true, heads: ['Day', 'Time', 'Meeting', 'Customer', ...(open ? [] : ['State'])], columns: [HOURS], first: plural(kept[0].length, 'meeting'),
    groups: kept[0].map(meeting => ({ items: [meeting], cells: [dayWords(meeting.date, today), `${meeting.from}–${meeting.to}`, meeting.subject, meeting.customer && shown(meeting.customer), ...(open ? [] : [meeting.state])] }))
  })
  const counted = kept.map((found, i) => found.filter(meeting => spans[i].from > today || meeting.state !== 'Later')), [found] = counted
  if (spans.length > 1) return measured(title, notes, spans, [MEETINGS, HOURS, TO_REPORT], counted, got.map(({ gone }) => !gone.length))
  if (!by) {
    const states = (['Reported', 'To report', 'Past midnight', 'Later'] as const).map(state => ({ cells: [state], items: found.filter(meeting => meeting.state === state) })).filter(({ items }) => items.length)
    return tabulate<Meeting>({ title, notes, heads: [''], columns: [MEETINGS, HOURS, SHARE], groups: states.length ? states : [{ cells: ['All'], items: [] }] })
  }
  // A meeting with three people is one meeting of each of them, and still one in the sum.
  const each = by === 'person' ? found.flatMap(meeting => (meeting.people.length ? meeting.people : ['No names']).map(person => ({ ...meeting, person }))) : found.map(meeting => ({ ...meeting, person: '' }))
  return tabulate<Meeting>({
    title, notes, all: found, newest: isPeriod(by), heads: HEADS[by], columns: by === 'person' ? [MEETINGS, HOURS, TO_REPORT] : [MEETINGS, HOURS, SHARE, TO_REPORT],
    groups: inOrder(by, [...split(by, each, spans[0], got[0].gone, today, ({ customer, person }) => (by === 'person' ? { key: person, cells: [person] } : { key: fold(customer), cells: [customer ? shown(customer) : 'No customer'] })).values()])
  })
}
/** The meetings of each month, null without a calendar. One that was reported in other words is known by its times alone, so as on Log the days
 *  on which a meeting looks open are asked for theirs. unsure: the days for which that was not possible. */
async function calendars(months: InsightMonth[], span: Span, source: LookSource, read: Reader) {
  const look = (timed: Map<string, HrsReport[]>) => months.map(({ month, rows }) => {
    const reports = rows.filter(({ date }) => !timed.has(date)).map((row): HrsReport => ({ ...row, comment: row.comment ?? '' })), all = source.meetings(month, [...reports, ...[...timed.values()].flat()])
    return all && meetingsOf(all, month, source.now).filter(meeting => within(span, meeting.date))
  })
  const first = look(new Map()), untimed = new Set(months.flatMap(({ rows }) => rows).filter(row => !isTimed(row)).map(({ date }) => date))
  const dates = given(first.flatMap(list => list ?? []).filter(({ state, date }) => (state === 'To report' || state === 'Past midnight') && untimed.has(date)).map(({ date }) => date)).sort()
  const days = await Promise.all(dates.slice(-OPEN_DAYS).map(async date => ({ date, reports: await read.day(date) }))), timed = new Map(days.flatMap(({ date, reports }) => (reports ? [[date, reports] as const] : [])))
  return { found: timed.size ? look(timed) : first, unsure: dates.length - timed.size }
}
/** Each meeting once, with what Log says about it. An entry for whole days is no meeting. */
function meetingsOf(all: LookMeeting[], month: string, now: number): Meeting[] {
  const reported = new Set(all.filter(meeting => meeting.reported).map(meetingKey)), isReported = (key: string) => reported.has(key), minutesOf = (time: string) => Number(time.slice(11, 13)) * 60 + Number(time.slice(14, 16))
  const open = new Set(meetingsToReport(all, month, now, isReported).rows.map(row => row.key)), late = new Set(pastMidnight(all, month, now, isReported))
  return [
    ...meetingsToReport(all, month, Infinity, () => false).rows.map(({ key, date, from, to, minutes, subject, meeting: { customer, people } }): Meeting => ({
      date, from, to, minutes, subject, customer, people, state: isReported(key) ? 'Reported' : open.has(key) ? 'To report' : 'Later'
    })),
    ...pastMidnight(all, month, Infinity, () => false).map((meeting): Meeting => ({
      date: meeting.startTime.slice(0, 10), from: meeting.startTime.slice(11, 16), to: meeting.endTime.slice(11, 16), minutes: 24 * 60 - minutesOf(meeting.startTime) + minutesOf(meeting.endTime),
      subject: meeting.subject.trim() || 'Meeting', customer: meeting.customer, people: meeting.people, state: isReported(meetingKey(meeting)) ? 'Reported' : late.has(meeting) ? 'Past midnight' : 'Later'
    }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.from.localeCompare(b.from))
}
/** A meeting belongs to a customer or to a person when the calendar says so, and also when its title names them. */
function chooseMeetings(q: Query, all: Meeting[], source: LookSource) {
  const places = [...placesOf([], source.routes), ...given(all.map(({ customer }) => customer)).map(customer => ({ customer, project: '', task: '' }))]
  const people = given(all.flatMap(meeting => meeting.people)).map((name): Known => ({ key: name, label: name, ways: [name] })), said = hasWords(q.words)
  const notes: string[] = [], names: string[] = [], tests = [(meeting: Meeting) => said(meeting.subject)]
  const narrow = (asked: string[], known: Known[], belongs: (meeting: Meeting, key: string) => boolean, routes?: Route[]) => {
    const each = asked.flatMap(name => {
      const { hits, close } = findName(name, known, routes), titles = [name, ...hits.flatMap(({ ways }) => ways)].map(hasWords)
      const test = (meeting: Meeting) => titles.some(has => has(meeting.subject)) || hits.some(({ key }) => belongs(meeting, key))
      if (hits.length || all.some(test)) names.push(hits.length ? several(hits.map(({ label }) => label)) : name)
      else notes.push(`"${name}" fits no meeting.${close.length ? ` Closest: ${several(close.map(({ label }) => label))}.` : ''}`)
      return hits.length || all.some(test) ? [test] : []
    })
    if (asked.length) tests.push(meeting => each.some(test => test(meeting)))
    return !asked.length || each.length > 0
  }
  const fine = [
    narrow(given(q.customers), knownAs('customer', places, source), (meeting, key) => fold(meeting.customer) === key, routesOf(places, source)),
    narrow(given([...q.projects, ...q.tasks]), [], () => false),
    narrow(given(q.people).filter(name => !SELF.test(name)), people, (meeting, key) => meeting.people.includes(key))
  ]
  return { notes, none: fine.includes(false), names: names.join(' · '), fits: (meeting: Meeting) => tests.every(test => test(meeting)) }
}

// ---------- caps and goals ----------
type Budget = Place & {
  kind: string
  minutes: number
  /** A cap of a project, that everybody uses. */
  shared: boolean
  used: () => Promise<number | null>
  note?: string
}
type Spent = Budget & { spent: number | null; inTime: (number | null)[] }
const CAP: Column<Spent>[] = [
  { head: 'Hours', value: ([one]) => one.minutes, text: clock },
  { head: 'Used', value: ([one]) => one.spent, text: clock },
  { head: 'Left', value: ([one]) => (one.spent === null ? null : one.minutes - one.spent), text: left => (left < 0 ? `${clock(-left)} over` : clock(left)) },
  { head: 'Percent', value: ([one]) => capPercent(one.spent, one.minutes), text: percent => `${percent}%` }
]
async function caps(q: Query, source: LookSource, read: Reader): Promise<Table> {
  const { today, missions, manager } = source, spans = q.from || q.to || isCompared(q) ? spansOf(q, today) : [], notes = spans.flatMap(span => span.notes)
  const months = spans.length ? given(spans.flatMap(span => monthsBetween(span.from, span.to))) : [today.slice(0, 7)]
  const mine = source.goals ?? [], goals = mine.length ? await Promise.all(months.map(async month => ({ month, data: await read.month(month) }))) : []
  const budgets: Budget[] = [
    ...projectCaps(missions ?? []).map(({ customer, project, minutes }) => ({ customer, project, task: '', kind: 'Project cap', minutes, shared: true, used: () => read.used(customer, project) })),
    ...taskCaps(missions ?? [], source.taskUsed).map(({ id, name, used, cap }) => {
      const { customerName, projectName } = missions!.find(mission => mission.id === id)!
      return { customer: customerName, project: projectName?.trim() || customerName, task: name, kind: 'Task cap', minutes: cap.minutes, shared: false, used: async () => used }
    }),
    ...goals.flatMap(({ month, data }) => ((data && goalsFor(data, today, mine)) ?? []).map(goal => ({
      customer: goal.customer, project: goal.project, task: '', kind: `Your goal, ${monthTitle(month)}, ${goal.status.toLowerCase()}`, minutes: goal.target, shared: false, used: async () => goal.actual,
      note: month === today.slice(0, 7) && goal.status !== 'Starts later' ? `${placeName({ ...goal, task: '' }, source)}: ${clock(goal.expected)} of the goal by today.` : undefined
    })))
  ]
  if (!missions) notes.push('The caps are not known.')
  if (!source.goals) notes.push('Your goals did not load.')
  notes.push(...goals.filter(({ data }) => !data || !goalsFor(data, today, mine)).map(({ month }) => `The goals of ${monthTitle(month)} are not known.`))

  const named = given([...q.customers, ...q.projects, ...q.tasks]).length > 0
  const asLine = ({ customer, project, task }: Budget): Line => ({ ...NO_LINE, customer, project, task, date: '' })
  const choice = choose({ ...q, words: '' }, budgets.map(asLine), source)
  // The database counts everybody's hours only for a manager and for those who report on the project themselves.
  const own = manager ? null : new Set((await Promise.all(recentMonths(today, 3).map(read.month))).flatMap(data => data?.rows ?? []).map(row => getSharedProjectKey(row.customer, row.project)))
  const isCap = ({ kind }: Budget) => kind.endsWith('cap'), isOwn = (budget: Budget) => !own || !isCap(budget) || own.has(keyOf.project(budget)), projects = new Set(choice.places?.map(keyOf.project))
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
  const title = what[0].toUpperCase() + what.slice(1) + (choice.names && ` for ${choice.names}`)
  if (choice.none) return nothing(title, [...choice.notes, ...notes])
  if (!rows.length) return nothing(title, [...(q.only === 'over' && found.length ? ['None of them is over.'] : missions && source.goals ? ['There is no cap and no goal.'] : []), ...choice.notes, ...notes])
  const table = tabulate<Spent>({
    title, heads: ['Project', 'Kind'], columns: [...CAP, ...spans.map((span, i): Column<Spent> => ({ head: when(span), value: ([one]) => one.inTime[i], text: clock }))],
    notes: [...choice.notes, ...(rows.some(isCap) ? ['Used is what everybody reported since the cap was set.'] : []), ...rows.flatMap(row => row.note ?? []), ...notes],
    groups: rows.map(row => ({ items: [row], cells: [placeName(row, source) + (row.task && ` · ${row.task}`), row.kind] }))
  })
  return { ...table, total: [] }
}
