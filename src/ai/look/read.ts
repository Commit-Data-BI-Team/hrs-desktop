import { monthsBetween, shiftDay } from '../../capForecast'
import { weekday, workDays, type WorkDay } from '../../commitments'
import type { HrsReport } from '../../meetingsToReport'
import { monthEnd, monthTitle } from '../../monthModel'
import type { InsightMonth, InsightRow } from '../../personalInsights'
import { personLines, personMonth, teamCalendar, type TeamPerson } from '../../teamView'
import type { LookSource } from '../look'
import { given, several, within, type Span } from '../tables'

// What a question reads: the reports and the days of the person or of colleagues, for whole months. What did not load is named, never a zero.

const AT_ONCE = 2
/** So many days of a list of reports are asked for their times. */
export const LIST_DAYS = 7
export type Place = { customer: string; project: string; task: string }
/** One report. kind: a day whose only report has no length, or a workday without any. They count as days and nowhere else. */
export type Line = Place & { date: string; from: string; to: string; minutes: number; comment: string; person: string; sort: InsightRow['category']; taskId?: number; meeting?: boolean; kind?: 'empty' | 'missing' }
export type Day = { date: string; person: string; target: number; minutes: number; missing: number | null; reported: boolean; state: '' | 'missing' | 'short'; off: string }
export const notLoaded = (names: string[]) => (names.length ? [`${several(names, 12)} did not load and ${names.length > 1 ? 'are' : 'is'} not counted.`] : [])

/** A task that is reported by hours alone starts and ends at the same time in HRS. */
export const isTimed = <T extends { from?: string | null; to?: string | null }>(report: T): report is T & { from: string; to: string } => Boolean(report.from && report.to && report.from !== report.to)
export const NO_LINE: Omit<Line, 'date'> = { from: '', to: '', customer: '', project: '', task: '', minutes: 0, comment: '', person: '', sort: 'unknown' }
export const lineOf = (row: InsightRow): Line => {
  const customer = row.customer.trim() || 'No customer'
  return {
    ...NO_LINE, date: row.date, customer, project: row.project.trim() || customer, task: row.task?.trim() || 'No task', taskId: row.taskId, minutes: row.minutes,
    ...(isTimed(row) ? { from: row.from, to: row.to } : {}), comment: row.comment?.trim() ?? '', sort: row.category, meeting: row.meeting
  }
}
/** lost: what did not load, in words. gone: the months of that. away: the people of that. */
export type Got = { lost: string[]; gone: string[]; away: string[] }
export type Found = Got & {
  lines: Line[]
  /** Asked for as well, but still to come. */
  later: Line[]
  months: InsightMonth[]
  /** The comments are known. */
  comments: boolean
}
export type Reader = ReturnType<typeof reader>
/** Everything is read once for all questions of a sentence, two requests at a time as on the other screens. */
export function reader(source: LookSource) {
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
      ...found, lost: [...found.lost, ...openNames(found.months)], comments: true, lines: [...all, ...empty].filter(line => within(span, line.date)),
      later: all.filter(line => line.date > span.to && line.date <= span.until)
    }
  }
  const openNames = (found: InsightMonth[]) => {
    const names = found.filter(data => data.namesKnown === false).map(data => monthTitle(data.month))
    return names.length ? [`Some customers of ${several(names, 12)} did not load, so their projects stand in their place.`] : []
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

/** The reports of a few days with the times that a month lacks. newest: of too many days the last ones, and not none. */
export async function timedLines<T extends Pick<Line, 'date' | 'from' | 'to' | 'taskId' | 'minutes' | 'comment'>>(lines: T[], read: Pick<Reader, 'day'>, most = LIST_DAYS, newest = false): Promise<T[]> {
  const dates = given(lines.filter(line => !line.from).map(line => line.date))
  if (dates.length > most && !newest) return lines
  const days = new Map(await Promise.all((newest ? dates.sort().slice(-most) : dates).map(async (date): Promise<[string, HrsReport[]]> => [date, [...((await read.day(date)) ?? [])]])))
  return lines.map(line => {
    const left = days.get(line.date) ?? [], at = line.from ? -1 : left.findIndex(report => report.taskId === line.taskId && report.minutes === line.minutes && report.comment === line.comment)
    const [found] = at < 0 ? [] : left.splice(at, 1)
    return found && isTimed(found) ? { ...line, from: found.from, to: found.to } : line
  })
}
/** Who did not load for one of two times is left out of both. */
export const present = (got: Got[]) => { const away = new Set(got.flatMap(found => found.away)); return ({ person }: { person: string }) => !away.has(person) }
/** Nothing at all loaded, so there is no number to show. */
export const isLost = (spans: Span[], got: Got[], people: TeamPerson[] | null) =>
  got.every(({ gone }, i) => gone.length === monthsBetween(spans[i].from, spans[i].to).length) || Boolean(people?.every(({ name }) => !present(got)({ person: name })))
