import dayjs from 'dayjs'
import { missingHours } from './missingHours'
import type { VContext, VDay, VMeeting, VMonthDay } from './smartV2Types'

// Read-only planning context for Smart Log 2.0. App.tsx supplies the live HRS
// readers; this module only verifies and reshapes what they return. A day that
// cannot be verified rejects with a readable message: it is never reported as
// empty, and no time, route or note is guessed. Nothing here writes to HRS.
//
// Assumptions (written from excerpts, not compiled): timed rows come back in
// report order (each is still checked by task and duration, and by the row's
// own range when HRS lists one); a Sunday-Thursday day with minWorkLog 0 is a
// day off (target 0) and is not flagged as a holiday.

type Row = VDay['entries'][number]
type Range = {from:string; to:string}
type Timed = Range & {taskId:number|string; hours_HHMM?:string}
type EntryLike = {taskId:number|string; hours_HHMM:string}
type DayLike<E> = {isHoliday?:boolean|null; minWorkLog?:number; reports:E[]}

export type SmartContextSource<E extends EntryLike, D extends DayLike<E>> = {
  today:string
  selected:string
  routes:VContext['routes']
  /** Starts one read under the current HRS session; throws when HRS is not readable. */
  open:()=>{
    live:()=>Promise<boolean>
    timed:(date:string, reports:E[])=>Promise<Timed[]>
  }
  holidays:(month:string)=>Promise<Set<string>>
  read:(start:string, end:string)=>Promise<{days?:D[]}|null|undefined>
  dateKey:(day:D)=>string
  target:(day:D)=>number
  /** Exact mapped mission id of a report, or null for a regular report. */
  mission:(date:string, entry:E, from:string, to:string)=>string|null
  clean:(entry:E)=>string
  range:(entry:E)=>Range|null
  /** The start and the end of every report of a day, '' where HRS does not say it clearly. Only to read. */
  times?:(date:string, reports:E[])=>Promise<Range[]>
  /** The task of a report in words. */
  name?:(entry:E)=>string
  /** The user's own loaded HRS month: for history and the totals of a day, never to decide what may be saved. */
  own:D[]
  /** Dates of the loaded month on which the company does not work, or null while the calendar is unknown. */
  closed?:()=>ReadonlySet<string>|null
  meetings:()=>VMeeting[]
  /** The meetings the Log screen counts as "to report" in a month. */
  toReport?:(month:string)=>VMeeting[]
}

export const SMART_CONTEXT_MAX_DAYS = 150
const CHANGED = 'HRS changed while your days were being read. Please try again.'

function clock(value:unknown):number|null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(value ?? '').trim())
  if (!m) return null
  const hours = Number(m[1]), minutes = Number(m[2])
  return hours < 24 && minutes < 60 ? hours * 60 + minutes : null
}

const text = (minutes:number) =>
  String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')

function slot(range:{from:unknown; to:unknown}|null|undefined) {
  const a = clock(range?.from), b = clock(range?.to)
  return a !== null && b !== null && a < b ? {from:text(a), to:text(b), minutes:b - a} : null
}

function minutesOf(hours:unknown):number|null {
  const m = /^(\d{1,3}):([0-5]\d)$/.exec(String(hours ?? '').trim())
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

const isDate = (date:string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && dayjs(date).format('YYYY-MM-DD') === date

export function buildSmartContext<E extends EntryLike, D extends DayLike<E>>(
  source:SmartContextSource<E, D>
):VContext {
  // An HRS row maps to an active route only when exactly one route matches:
  // the mapped mission's shared route, or the regular route of that task.
  const route = (date:string, entry:E, range:Range|null):Pick<Row, 'routeId'|'customerName'|'candidateIds'> => {
    try {
      const mission = source.mission(date, entry, range?.from ?? '', range?.to ?? '')
      const task = Number(entry.taskId), hits = new Map<string, string>()
      for (const r of source.routes) {
        const shared = String(r.taskValue).startsWith('pm-mission:')
        const match = mission
          ? r.taskValue === 'pm-mission:' + mission
          : !shared && !r.issue && Number.isSafeInteger(task) && task > 0 && r.taskId === task
        if (match) hits.set(r.id, r.customerName)
      }
      const ids = Array.from(hits.keys())
      if (ids.length === 1) return {routeId:ids[0], customerName:hits.get(ids[0])}
      return ids.length ? {routeId:'', candidateIds:ids} : {routeId:''}
    } catch { return {routeId:''} }
  }

  const days = async (dates:string[]):Promise<Record<string, VDay>> => {
    const wanted = Array.from(new Set(dates))
    if (!wanted.length) return {}
    if (wanted.length > SMART_CONTEXT_MAX_DAYS) {
      throw Error(`That covers ${wanted.length} days. Please plan up to ${SMART_CONTEXT_MAX_DAYS} days at a time.`)
    }
    const bad = wanted.find(date => !isDate(date))
    if (bad !== undefined) throw Error(`"${bad}" is not a calendar date.`)
    const session = source.open()
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    const byMonth = new Map<string, string[]>()
    for (const date of wanted) byMonth.set(date.slice(0, 7), [...(byMonth.get(date.slice(0, 7)) ?? []), date])
    const out:Record<string, VDay> = {}
    for (const [month, list] of Array.from(byMonth)) {
      const holidays = await source.holidays(month).catch(() => null)
      if (!holidays) throw Error(`The holiday calendar for ${month} is unavailable, so those days were not planned.`)
      const start = list.length === 1 ? list[0] : `${month}-01`
      const end = list.length === 1 ? list[0] : dayjs(start).endOf('month').format('YYYY-MM-DD')
      const report = await source.read(start, end).catch(() => null)
      if (!report || !Array.isArray(report.days)) throw Error(`Your HRS reports for ${month} could not be read.`)
      for (const date of list) {
        const found = report.days.filter(day => source.dateKey(day) === date)
        if (found.length !== 1 || !Array.isArray(found[0].reports)) {
          throw Error(`HRS did not return ${date}, so nothing was assumed for it.`)
        }
        const day = found[0], reports:E[] = day.reports
        const unverified = Error(`The reported times on ${date} could not be verified, so that day was not planned.`)
        const timed = reports.length ? await session.timed(date, reports).catch(() => null) : []
        if (!timed || timed.length !== reports.length) throw unverified
        const slots = timed.map(row => ({task:Number(row.taskId), at:slot(row)}))
        const used = new Set<number>(), entries:Row[] = []
        let logged = 0
        for (let i = 0; i < reports.length; i++) {
          const entry = reports[i], span = minutesOf(entry.hours_HHMM)
          const own = slot(source.range(entry)), task = Number(entry.taskId)
          const verified = timed[i]
          // An hourly row consumes minutes, not a fabricated clock interval.
          // Only the verified, order-preserving day reader can mark both clocks empty.
          if (!own && !used.has(i) && verified.from === '' && verified.to === '' &&
              Number(verified.taskId) === task && span && minutesOf(verified.hours_HHMM) === span) {
            entries.push({...route(date, entry, null), date, from:'', to:'', comment:source.clean(entry),
              defaultHours:false, durationMinutes:span})
            logged += span
            used.add(i)
            continue
          }
          const fits = (j:number) => {
            const s = slots[j]
            return !used.has(j) && s.task === task && s.at !== null && s.at.minutes === span &&
              (!own || (own.from === s.at.from && own.to === s.at.to))
          }
          let j = fits(i) ? i : -1
          if (j < 0) {
            const options = slots.map((_, k) => k).filter(fits)
            if (options.length === 1) j = options[0]
          }
          const at = j < 0 ? null : slots[j].at
          if (!at || span === null) throw unverified
          used.add(j)
          entries.push({
            ...route(date, entry, at),
            date, from:at.from, to:at.to, comment:source.clean(entry),
            defaultHours:false, durationMinutes:span
          })
          logged += span
        }
        // Explicit holidays only; a zero minimum alone is a day off, not a holiday.
        const holiday = Boolean(day.isHoliday) || holidays.has(date)
        const raw = holiday || dayjs(date).day() > 4 ? 0 : Number(source.target(day))
        out[date] = {date, target:Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0, logged, holiday, entries}
      }
    }
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    return out
  }

  const total = (reports:E[]) => reports.reduce((n, entry) => n + (minutesOf(entry.hours_HHMM) ?? 0), 0)

  // One month, read now. The rule for "missing" is missingHours(), the same as in the counters on the Log screen.
  const missing = async (month:string) => {
    if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) throw Error(`"${month}" is not a month.`)
    const session = source.open()
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    const holidays = await source.holidays(month).catch(() => null)
    if (!holidays) throw Error(`The holiday calendar for ${month} is unavailable, so nothing was listed.`)
    const start = `${month}-01`
    const report = await source.read(start, dayjs(start).endOf('month').format('YYYY-MM-DD')).catch(() => null)
    if (!report || !Array.isArray(report.days)) throw Error(`Your HRS reports for ${month} could not be read.`)
    const days = report.days.map(day => ({date:source.dateKey(day), minWorkLog:parseFloat(String(day.minWorkLog)), isHoliday:Boolean(day.isHoliday)}))
    const logged = new Map<string, number>()
    for (const day of report.days) if (day.reports?.length) logged.set(source.dateKey(day), total(day.reports))
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    const found = missingHours(month, source.today, days, Array.from(holidays), logged)
    // A workday that HRS left out of its answer is not an empty day.
    const gone = [...found.empty, ...found.short].find(gap => days.filter(day => day.date === gap.date).length !== 1)
    if (gone) throw Error(`HRS did not return ${gone.date}, so nothing was listed.`)
    return found
  }

  // Only to read and to talk about, so one unclear day refuses nothing: what HRS does not say stays open.
  const month = async (name:string, near:string[]):Promise<VMonthDay[]> => {
    const session = source.open(), start = `${name}-01`
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    const [holidays, report] = await Promise.all([source.holidays(name).catch(() => new Set<string>()),
      source.read(start, dayjs(start).endOf('month').format('YYYY-MM-DD')).catch(() => null)])
    if (!report || !Array.isArray(report.days)) throw Error(`Your HRS reports for ${name} could not be read.`)
    const days = report.days.flatMap(day => {
      const date = source.dateKey(day)
      return isDate(date) ? [{day, date, reports:Array.isArray(day.reports) ? day.reports : []}] : []
    })
    const asked = days.filter(({date, reports}) => near.includes(date) && reports.length), exact = new Map<string, Range[]>()
    for (let i = 0; i < asked.length; i += 3) await Promise.all(asked.slice(i, i + 3).map(async ({date, reports}) => {
      const times = await source.times?.(date, reports).catch(() => null)
      if (times?.length === reports.length) exact.set(date, times)
    }))
    if (!await session.live().catch(() => false)) throw Error(CHANGED)
    return days.map(({day, date, reports}) => {
      const holiday = Boolean(day.isHoliday) || holidays.has(date), raw = holiday || dayjs(date).day() > 4 ? 0 : Number(source.target(day))
      return {date, holiday, target:Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0, reports:reports.map((entry, at) => {
        const span = slot(source.range(entry)) ?? slot(exact.get(date)?.[at]), found = route(date, entry, span)
        return {...found, date, from:span?.from ?? '', to:span?.to ?? '', comment:source.clean(entry), defaultHours:false,
          durationMinutes:minutesOf(entry.hours_HHMM) ?? 0, at, taskId:Number(entry.taskId), ...(found.routeId ? {} : {name:source.name?.(entry) ?? ''})}
      })}
    })
  }

  const reported = (date:string) => {
    const found = source.own.filter(day => source.dateKey(day) === date)
    if (found.length !== 1 || !Array.isArray(found[0].reports)) return null
    const closed = source.closed ? source.closed() : null
    if (!closed) return null
    const off = Boolean(found[0].isHoliday) || closed.has(date) || dayjs(date).day() > 4
    const target = off ? 0 : Number(source.target(found[0]))
    return {minutes:total(found[0].reports), target:Number.isFinite(target) && target > 0 ? Math.round(target) : 0}
  }

  let meetings:VMeeting[]|undefined, history:Row[]|undefined
  return {
    today:source.today,
    selected:source.selected,
    routes:source.routes,
    days,
    own:source.own,
    reported,
    missing,
    month,
    toReport:source.toReport,
    get meetings() {
      if (!meetings) {
        try { meetings = source.meetings() } catch { meetings = [] }
      }
      return meetings
    },
    // Own HRS rows with a uniquely mapped active route. Notes are never copied.
    get history() {
      if (!history) {
        history = []
        try {
          for (const day of source.own) {
            const date = source.dateKey(day), reports:E[] = day.reports
            if (!isDate(date) || !Array.isArray(reports)) continue
            for (const entry of reports) {
              const span = minutesOf(entry.hours_HHMM), own = slot(source.range(entry))
              const found = route(date, entry, own)
              if (!span || !found.routeId) continue
              const exact = own && own.minutes === span ? own : null
              history.push({
                date, from:exact?.from ?? '', to:exact?.to ?? '', comment:'',
                routeId:found.routeId, customerName:found.customerName,
                defaultHours:false, durationMinutes:span
              })
            }
          }
        } catch { /* keep only the rows verified so far */ }
      }
      return history
    }
  }
}

/** The same context with another selected day, or as it was on another day. The lazy lists stay lazy, so nothing is computed for a mere copy. */
export function onDay(ctx:VContext, selected:string, today = ctx.today):VContext {
  if (!isDate(selected) || (selected === ctx.selected && today === ctx.today)) return ctx
  return {
    today, selected, routes:ctx.routes, days:ctx.days, own:ctx.own, reported:ctx.reported, missing:ctx.missing,
    month:ctx.month, toReport:ctx.toReport,
    get meetings() { return ctx.meetings },
    get history() { return ctx.history },
    random:ctx.random
  }
}
